/** Pure rules of the multi-agent view: columns, location groups, verdicts and totals. */
import { AgentRunStatus } from '@devdigest/shared';
import type {
  AgentColumn,
  AgentRunEstimate,
  Conflict,
  ConflictTake,
  Severity,
} from '@devdigest/shared';
import type { AgentRunRow } from '../../db/rows.js';
import { findingRowToDto } from '../../platform/finding-dto.js';
import { lineRange, sharesLine, type Location } from '../../platform/finding-location.js';
import { SEVERITY_RANK, UNKNOWN_AGENT_NAME } from './constants.js';
import type { AgentRunRecord, EstimateRecord, RunReviewRecord } from './types.js';

type ColumnFinding = AgentColumn['findings'][number];
type Verdict = ConflictTake['verdict'];

/**
 * One column. Findings, verdict, score and summary are shown only while the run is `done`:
 * the review row is stored slightly before the status changes.
 */
export function toColumn(
  { run, currentAgentName }: AgentRunRecord,
  review: RunReviewRecord | undefined,
  evalCaseIds: ReadonlyMap<string, string> = new Map(),
  memoryIds: ReadonlyMap<string, string> = new Map(),
): AgentColumn {
  // The column is free text; anything unrecognised must not look like a success or as in flight.
  const parsed = AgentRunStatus.safeParse(run.status);
  const status = parsed.success ? parsed.data : 'failed';
  const result = status === 'done' ? review : undefined;
  return {
    run_id: run.id,
    agent_id: run.agentId,
    agent_name: run.agentName || currentAgentName || UNKNOWN_AGENT_NAME,
    provider: run.provider,
    model: run.model,
    status,
    error: run.error,
    verdict: result?.verdict ?? null,
    score: status === 'done' ? (result?.score ?? run.score) : null,
    summary: result?.summary ?? null,
    duration_ms: run.durationMs,
    cost_usd: run.costUsd,
    findings: (result?.findings ?? []).map((f) =>
      findingRowToDto(f, evalCaseIds.get(f.id) ?? null, memoryIds.get(f.id) ?? null),
    ),
  };
}

/** Columns are ordered by agent name, then run id. */
export function compareColumns(a: AgentColumn, b: AgentColumn): number {
  return a.agent_name.localeCompare(b.agent_name) || a.run_id.localeCompare(b.run_id);
}

/** `no_result` unless done; `ignored` without findings here; else the highest severity. */
export function verdictFor(
  status: AgentColumn['status'],
  findings: readonly { severity: Severity }[],
): Verdict {
  if (status !== 'done') return 'no_result';
  let highest: Severity | undefined;
  for (const { severity } of findings) {
    if (!highest || SEVERITY_RANK[severity] > SEVERITY_RANK[highest]) highest = severity;
  }
  return highest ?? 'ignored';
}

/** The finished agents disagree: one did not flag it, or two differ in severity. */
export function isConflict(verdicts: readonly Verdict[]): boolean {
  return new Set(verdicts.filter((v) => v !== 'no_result')).size > 1;
}

interface Placed {
  finding: ColumnFinding;
  column: number;
  lo: number;
  hi: number;
}

function toGroup(columns: readonly AgentColumn[], members: Placed[]): Conflict {
  // Highest severity, then lowest start line, then column order.
  const [lead] = [...members].sort(
    (a, b) =>
      SEVERITY_RANK[b.finding.severity] - SEVERITY_RANK[a.finding.severity] ||
      a.lo - b.lo ||
      a.column - b.column,
  );
  const takes = columns.map((column, index): ConflictTake => {
    const own = members.filter((m) => m.column === index).map((m) => m.finding);
    return {
      run_id: column.run_id,
      agent_id: column.agent_id,
      persona: column.agent_name,
      verdict: verdictFor(column.status, own),
      finding_ids: own.map((f) => f.id),
    };
  });
  return {
    file: lead!.finding.file,
    start_line: Math.min(...members.map((m) => m.lo)),
    end_line: Math.max(...members.map((m) => m.hi)),
    title: lead!.finding.title,
    is_conflict: isConflict(takes.map((t) => t.verdict)),
    takes,
  };
}

/**
 * Location groups: same file and overlapping lines, directly or through other findings.
 * Every finding lands in exactly one group. Ordered by file, then start line.
 * `columns` must already be in display order; each group has one take per column.
 */
export function groupFindings(columns: readonly AgentColumn[]): Conflict[] {
  const placed: Placed[] = columns.flatMap((c, column) =>
    c.findings.map((finding) => ({ finding, column, ...lineRange(finding) })),
  );
  placed.sort(
    (a, b) =>
      a.finding.file.localeCompare(b.finding.file) ||
      a.lo - b.lo ||
      a.column - b.column ||
      a.hi - b.hi ||
      a.finding.id.localeCompare(b.finding.id),
  );

  // Sorted by start line, so an item can only overlap the group opened last.
  const groups: { span: Location; members: Placed[] }[] = [];
  for (const item of placed) {
    const open = groups.at(-1);
    if (open && sharesLine(open.span, item.finding)) {
      open.span.end_line = Math.max(open.span.end_line, item.hi);
      open.members.push(item);
    } else {
      const span = { file: item.finding.file, start_line: item.lo, end_line: item.hi };
      groups.push({ span, members: [item] });
    }
  }
  return groups.map((g) => toGroup(columns, g.members));
}

/**
 * Wall clock of the whole run: up to now while an agent run is active, else up to the latest
 * finish. Null when nothing recorded a finish (reaped after a restart).
 */
export function totalDuration(
  ranAt: Date,
  runs: readonly Pick<AgentRunRow, 'status' | 'finishedAt'>[],
  now: number,
): number | null {
  const active = runs.some((r) => r.status === 'queued' || r.status === 'running');
  const finishes = runs.flatMap((r) => (r.finishedAt ? [r.finishedAt.getTime()] : []));
  if (!active && finishes.length === 0) return null;
  const end = active ? now : Math.max(...finishes);
  // `ran_at` is the database clock and `finished_at` the API's: never go negative.
  return Math.max(0, end - ranAt.getTime());
}

/** Sum of the known costs; null when none is known. */
export function totalCost(costs: readonly (number | null)[]): number | null {
  const known = costs.filter((c): c is number => c !== null);
  return known.length === 0 ? null : known.reduce((sum, c) => sum + c, 0);
}

export function toEstimate(record: EstimateRecord): AgentRunEstimate {
  return {
    agent_id: record.agentId,
    avg_duration_ms: record.avgDurationMs === null ? null : Math.round(record.avgDurationMs),
    avg_cost_usd: record.avgCostUsd,
    sample_size: record.sampleSize,
  };
}
