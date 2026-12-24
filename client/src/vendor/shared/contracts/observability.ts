import { z } from 'zod';
import { Severity } from './findings.js';
import { FindingRecord } from './review-api.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 * These are NEW contracts (A5 owns this file; the barrel re-exports it). They
 * sit alongside A2's `review-api.ts`:
 *   - MultiAgentRun        the response of GET /multi-agent-runs/:id
 *   - AgentColumn          one agent run's column in the multi-agent view
 *   - Conflict / ConflictTake  a location group and each agent's stance on it
 *   - AgentStats           per-agent quality aggregates (GET /agents/:id/stats)
 *   - CuratorResult        the cross-session memory curator outcome
 *
 * The single-document run trace itself stays in `contracts/trace.ts` (RunTrace).
 */

// ---------------------------------------------------------------------------
// Multi-Agent Review
// ---------------------------------------------------------------------------

/** Lifecycle of one agent run. */
export const AgentRunStatus = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);
export type AgentRunStatus = z.infer<typeof AgentRunStatus>;

/** One agent run's column in the multi-agent review. */
export const AgentColumn = z.object({
  run_id: z.string(),
  /** Null once the agent is deleted. */
  agent_id: z.string().nullable(),
  /** Stored with the run, so it survives the agent's deletion. */
  agent_name: z.string(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: AgentRunStatus,
  error: z.string().nullable(),
  verdict: z.string().nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  /** Empty unless status = done. */
  findings: z.array(FindingRecord),
});
export type AgentColumn = z.infer<typeof AgentColumn>;

/** One agent run's stance on a location group. */
export const ConflictTake = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  /** The agent's name. */
  persona: z.string(),
  /** Highest severity it flagged, 'ignored' (done, nothing here) or 'no_result' (not done). */
  verdict: z.union([Severity, z.literal('ignored'), z.literal('no_result')]),
  /** Ids of this run's findings in the group; they point into its column. */
  finding_ids: z.array(z.string()),
});
export type ConflictTake = z.infer<typeof ConflictTake>;

/**
 * One location group: findings of a run that name the same file and overlapping
 * lines. `is_conflict` marks the groups where the finished agents disagree.
 * Computed from persisted findings; not stored.
 */
export const Conflict = z.object({
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  /** Title of the highest-severity finding. */
  title: z.string(),
  is_conflict: z.boolean(),
  /** One per column, in column order. */
  takes: z.array(ConflictTake),
});
export type Conflict = z.infer<typeof Conflict>;

/** Response of GET /multi-agent-runs/:id. */
export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int(),
  pr_title: z.string(),
  head_sha: z.string(),
  ran_at: z.string(),
  agent_count: z.number().int(),
  /** Wall clock; null when no agent run recorded a finish. */
  total_duration_ms: z.number().int().nullable(),
  /** Sum of the known costs; null when none is known. */
  total_cost_usd: z.number().nullable(),
  columns: z.array(AgentColumn),
  /** Every location group, conflict or not. */
  conflicts: z.array(Conflict),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

/** Response of GET /pulls/:id/multi-agent. */
export const LatestMultiAgentRun = z.object({
  latest: z.object({ id: z.string(), ran_at: z.string() }).nullable(),
});
export type LatestMultiAgentRun = z.infer<typeof LatestMultiAgentRun>;

/** One item of GET /agents/run-estimates. */
export const AgentRunEstimate = z.object({
  agent_id: z.string(),
  avg_duration_ms: z.number().int().nullable(),
  avg_cost_usd: z.number().nullable(),
  sample_size: z.number().int(),
});
export type AgentRunEstimate = z.infer<typeof AgentRunEstimate>;

// ---------------------------------------------------------------------------
// Per-agent Stats (GET /agents/:id/stats)
// ---------------------------------------------------------------------------

/** A single (date, value) point for a sparkline/trend. */
export const StatPoint = z.object({ label: z.string(), value: z.number() });
export type StatPoint = z.infer<typeof StatPoint>;

export const AgentStats = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  runs: z.number().int(),
  findings_total: z.number().int(),
  /** accept-rate is the headline quality signal. 0..1 over acted findings. */
  accepted: z.number().int(),
  dismissed: z.number().int(),
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  dismiss_rate: z.number().nullable(),
  avg_findings_per_run: z.number().nullable(),
  total_cost_usd: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  avg_latency_ms: z.number().nullable(),
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
  /** recent runs for a small trend chart (oldest→newest). */
  trend: z.array(StatPoint),
});
export type AgentStats = z.infer<typeof AgentStats>;

// ---------------------------------------------------------------------------
// Cross-session memory curator
// ---------------------------------------------------------------------------

/** A merge the curator performed (or would perform in dry-run). */
export const CuratorMerge = z.object({
  kept_id: z.string(),
  merged_ids: z.array(z.string()),
  content: z.string(),
  similarity: z.number(),
});
export type CuratorMerge = z.infer<typeof CuratorMerge>;

export const CuratorResult = z.object({
  scanned: z.number().int(),
  merges: z.array(CuratorMerge),
  removed: z.number().int(),
  dry_run: z.boolean(),
});
export type CuratorResult = z.infer<typeof CuratorResult>;
