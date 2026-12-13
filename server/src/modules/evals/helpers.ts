import type {
  EvalAlert,
  EvalCase,
  EvalCaseResult,
  EvalCaseResultSummary,
  EvalCaseSummary,
  EvalMetricName,
  EvalMetrics,
  EvalRunRecord,
  EvalTrendPoint,
} from '@devdigest/shared';
import { ALERT_DROP_PP } from './constants.js';
import type {
  CaseSummaryRow,
  EvalCaseRow,
  FullResultRow,
  LastResultRow,
  RunSummaryRow,
} from './types.js';

const METRIC_NAMES: readonly EvalMetricName[] = ['recall', 'precision', 'citation_accuracy'];

// ---- metrics --------------------------------------------------------------

/** `current − previous` in percentage points, without floating-point noise. */
function deltaPp(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  return Math.round((current - previous) * 1e8) / 1e6;
}

export function metricDeltas(current: EvalMetrics, previous: EvalMetrics): EvalMetrics {
  return {
    recall: deltaPp(current.recall, previous.recall),
    precision: deltaPp(current.precision, previous.precision),
    citation_accuracy: deltaPp(current.citation_accuracy, previous.citation_accuracy),
  };
}

const metricsOf = (run: EvalRunRecord): EvalMetrics => ({
  recall: run.recall,
  precision: run.precision,
  citation_accuracy: run.citation_accuracy,
});

/**
 * Deltas of the shown run against the previous completed run of the same
 * dataset version. A partial run covers fewer cases, so it gets none.
 */
export function runDeltas(
  latest: EvalRunRecord | null,
  previous: EvalRunRecord | null,
): EvalMetrics | null {
  if (!latest || latest.status !== 'completed' || !isComparable(latest, previous)) return null;
  return metricDeltas(metricsOf(latest), metricsOf(previous));
}

/** Metrics of the latest completed run that fell by at least one percentage point. */
export function dropAlerts(
  latestCompleted: EvalRunRecord | null,
  previous: EvalRunRecord | null,
): EvalAlert[] {
  if (!latestCompleted || !isComparable(latestCompleted, previous)) return [];
  const deltas = metricDeltas(metricsOf(latestCompleted), metricsOf(previous));
  return METRIC_NAMES.flatMap((metric) => {
    const drop = -(deltas[metric] ?? 0);
    // The tolerance keeps a drop of exactly 1 pt (0.91 → 0.90) on the right side.
    return drop >= ALERT_DROP_PP - 1e-9
      ? [{ metric, drop, agent_version: latestCompleted.agent_version }]
      : [];
  });
}

function isComparable(run: EvalRunRecord, previous: EvalRunRecord | null): previous is EvalRunRecord {
  return (
    previous !== null &&
    previous.status === 'completed' &&
    previous.dataset_version === run.dataset_version
  );
}

/** Trend points of the runs that have metrics, oldest first. `runs` is newest first. */
export function toTrend(runs: readonly EvalRunRecord[]): EvalTrendPoint[] {
  return runs
    .filter((r) => r.status === 'completed' || r.status === 'partial')
    .map((r) => ({
      run_id: r.id,
      ran_at: r.ran_at,
      status: r.status,
      ...metricsOf(r),
      model: r.model,
      agent_version: r.agent_version,
      dataset_version: r.dataset_version,
      cost_usd: r.cost_usd,
      trials: r.trials,
    }))
    .reverse();
}

// ---- rows → DTOs ----------------------------------------------------------

export function runToDto(row: RunSummaryRow): EvalRunRecord {
  return {
    id: row.id,
    agent_id: row.agentId,
    agent_name: row.agentName,
    status: row.status,
    ran_at: row.ranAt.toISOString(),
    duration_ms: row.durationMs,
    agent_version: row.agentVersion,
    provider: row.provider,
    model: row.model,
    // Null only for single-case runs, which are never returned as a run record.
    dataset_version: row.datasetVersion ?? 0,
    trials: row.trials,
    executions_done: row.executionsDone,
    executions_total: row.executionsTotal,
    recall: row.recall,
    precision: row.precision,
    citation_accuracy: row.citationAccuracy,
    invalid_citations: row.invalidCitations,
    unlabelled: row.unlabelled,
    cases_passed: row.casesPassed,
    cases_scored: row.casesScored,
    cases_errored: row.casesErrored,
    cases_total: row.casesTotal,
    cost_usd: row.costUsd,
    skills_changed: row.skillsChanged,
    error: row.error,
  };
}

/** `currentHash` is the case's content now; null when the case no longer exists. */
function resultSummaryToDto(
  row: Omit<LastResultRow, 'kind'>,
  kind: LastResultRow['kind'],
  currentHash: string | null,
): EvalCaseResultSummary {
  return {
    run_id: row.runId,
    case_id: row.caseId,
    kind,
    status: row.status,
    finished_at: row.finishedAt.toISOString(),
    error: row.error,
    stale: currentHash !== null && currentHash !== row.contentHash,
  };
}

export function resultToDto(row: FullResultRow, currentHash: string | null): EvalCaseResult {
  const { result, snapshot } = row;
  return {
    ...resultSummaryToDto(result, row.kind, currentHash),
    case_name: result.caseName,
    input_diff: snapshot.input_diff,
    input_meta: snapshot.input_meta,
    expected_output: snapshot.expected_output,
    trials: result.trials,
    duration_ms: result.durationMs,
    cost_usd: result.costUsd,
  };
}

function caseBase(row: CaseSummaryRow) {
  return {
    id: row.id,
    owner_kind: row.ownerKind,
    owner_id: row.ownerId,
    name: row.name,
    status: row.status,
    expected_output: row.expectedOutput,
    source_finding_id: row.sourceFindingId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export function caseToSummaryDto(
  row: CaseSummaryRow,
  last: LastResultRow | undefined,
): EvalCaseSummary {
  return {
    ...caseBase(row),
    last_result: last ? resultSummaryToDto(last, last.kind, row.contentHash) : null,
  };
}

export function caseToDto(row: EvalCaseRow, last: FullResultRow | undefined): EvalCase {
  return {
    ...caseBase(row),
    input_diff: row.inputDiff,
    input_meta: row.inputMeta,
    notes: row.notes,
    last_result: last ? resultToDto(last, row.contentHash) : null,
  };
}
