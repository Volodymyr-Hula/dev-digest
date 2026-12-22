import { z } from 'zod';

/**
 * Agent evals (SPEC-04) — the regression set of a reviewer agent.
 *
 * This file is byte-identical in `server/src/vendor/shared` and
 * `client/src/vendor/shared`; `server/test/evals-contract-mirror.test.ts` fails
 * when the copies differ. It imports only `zod`, so it does not depend on
 * contract files whose copies already drifted.
 */

export const EvalOwnerKind = z.enum(['skill', 'agent']);
export type EvalOwnerKind = z.infer<typeof EvalOwnerKind>;

// ---- Cases ----

const EvalRangeFields = {
  file: z.string().min(1),
  start_line: z.number().int().min(1),
  end_line: z.number().int().min(1),
};

/** Exactly one expectation per case; line ranges are inclusive, new-side lines. */
export const EvalExpectation = z.union([
  z.object({ type: z.literal('must_find'), ...EvalRangeFields }).strict(),
  z.object({ type: z.literal('must_not_flag'), ...EvalRangeFields }).strict(),
  z.object({ type: z.literal('must_not_flag'), whole_diff: z.literal(true) }).strict(),
]);
export type EvalExpectation = z.infer<typeof EvalExpectation>;

/** PR title and body given to the agent together with the diff. */
export const EvalInputMeta = z.object({
  title: z.string().nullable(),
  body: z.string().nullable(),
});
export type EvalInputMeta = z.infer<typeof EvalInputMeta>;

/** A draft waits for the user's confirmation and never takes part in a set run. */
export const EvalCaseStatus = z.enum(['draft', 'active']);
export type EvalCaseStatus = z.infer<typeof EvalCaseStatus>;

/** Create/update payload of a hand-written case. */
export const EvalCaseInput = z.object({
  name: z.string().trim().min(1),
  input_diff: z.string(),
  input_meta: EvalInputMeta,
  expected_output: EvalExpectation,
  notes: z.string().nullable(),
});
export type EvalCaseInput = z.infer<typeof EvalCaseInput>;

// ---- Results ----

export const EvalFindingOutcome = z.enum([
  'matched',
  'false_positive',
  'unlabelled',
  'invalid_citation',
]);
export type EvalFindingOutcome = z.infer<typeof EvalFindingOutcome>;

/** A finding the agent returned in a trial, kept or dropped by the grounding gate. */
export const EvalFinding = z.object({
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  severity: z.string(),
  category: z.string(),
  title: z.string(),
  rationale: z.string(),
  outcome: EvalFindingOutcome,
  /** Set only for `invalid_citation`. */
  drop_reason: z.string().nullable(),
});
export type EvalFinding = z.infer<typeof EvalFinding>;

/** One execution of the agent on one case. `passed` is null when it errored. */
export const EvalTrial = z.object({
  index: z.number().int(),
  passed: z.boolean().nullable(),
  findings: z.array(EvalFinding),
  error: z.string().nullable(),
  duration_ms: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type EvalTrial = z.infer<typeof EvalTrial>;

export const EvalCaseResultStatus = z.enum(['passed', 'failed', 'errored']);
export type EvalCaseResultStatus = z.infer<typeof EvalCaseResultStatus>;

export const EvalCaseResultSummary = z.object({
  run_id: z.string(),
  case_id: z.string(),
  kind: z.enum(['set', 'single']),
  status: EvalCaseResultStatus,
  finished_at: z.string(),
  error: z.string().nullable(),
  /** The case's content differs from the content this result was computed from. */
  stale: z.boolean(),
});
export type EvalCaseResultSummary = z.infer<typeof EvalCaseResultSummary>;

/** Full result of a case; the case content comes from the run's own snapshot. */
export const EvalCaseResult = EvalCaseResultSummary.extend({
  case_name: z.string(),
  input_diff: z.string(),
  input_meta: EvalInputMeta,
  expected_output: EvalExpectation,
  trials: z.array(EvalTrial),
  duration_ms: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

/** List item: no diff and no trial details (a full list could be 20 MB). */
export const EvalCaseSummary = z.object({
  id: z.string(),
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  name: z.string(),
  status: EvalCaseStatus,
  expected_output: EvalExpectation,
  source_finding_id: z.string().nullable(),
  last_result: EvalCaseResultSummary.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type EvalCaseSummary = z.infer<typeof EvalCaseSummary>;

export const EvalCase = EvalCaseSummary.extend({
  input_diff: z.string(),
  input_meta: EvalInputMeta,
  notes: z.string().nullable(),
  last_result: EvalCaseResult.nullable(),
});
export type EvalCase = z.infer<typeof EvalCase>;

// ---- Set runs ----

export const EvalRunStatus = z.enum(['running', 'completed', 'partial', 'failed', 'cancelled']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

export const EvalRunInput = z.object({ trials: z.number().int().min(1).max(5) });
export type EvalRunInput = z.infer<typeof EvalRunInput>;

/** One set run: all active cases × trials. A metric without a value is null. */
export const EvalRunRecord = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  status: EvalRunStatus,
  ran_at: z.string(),
  duration_ms: z.number().int().nullable(),
  agent_version: z.number().int(),
  provider: z.string(),
  model: z.string(),
  dataset_version: z.number().int(),
  trials: z.number().int(),
  executions_done: z.number().int(),
  executions_total: z.number().int(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  invalid_citations: z.number().int(),
  unlabelled: z.number().int(),
  cases_passed: z.number().int(),
  cases_scored: z.number().int(),
  cases_errored: z.number().int(),
  cases_total: z.number().int(),
  cost_usd: z.number().nullable(),
  /** Same agent version as the previous set run, but different skills. */
  skills_changed: z.boolean(),
  error: z.string().nullable(),
});
export type EvalRunRecord = z.infer<typeof EvalRunRecord>;

export const EvalRunSkill = z.object({
  id: z.string(),
  name: z.string(),
  version: z.number().int(),
  body: z.string(),
  trusted: z.boolean(),
});
export type EvalRunSkill = z.infer<typeof EvalRunSkill>;

/** The agent configuration captured when the run started; skills in prompt order. */
export const EvalRunConfig = z.object({
  provider: z.string(),
  model: z.string(),
  strategy: z.string(),
  system_prompt: z.string(),
  skills: z.array(EvalRunSkill),
});
export type EvalRunConfig = z.infer<typeof EvalRunConfig>;

export const EvalRunDetail = EvalRunRecord.extend({
  config: EvalRunConfig,
  results: z.array(EvalCaseResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

// ---- Comparison ----

export const EvalMetricName = z.enum(['recall', 'precision', 'citation_accuracy']);
export type EvalMetricName = z.infer<typeof EvalMetricName>;

export const EvalMetrics = z.object({
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
});
export type EvalMetrics = z.infer<typeof EvalMetrics>;

export const EvalConfigChange = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('provider'), from: z.string(), to: z.string() }),
  z.object({ kind: z.literal('model'), from: z.string(), to: z.string() }),
  z.object({ kind: z.literal('strategy'), from: z.string(), to: z.string() }),
  z.object({ kind: z.literal('skill_added'), name: z.string(), version: z.number().int() }),
  z.object({ kind: z.literal('skill_removed'), name: z.string(), version: z.number().int() }),
  z.object({
    kind: z.literal('skill_version'),
    name: z.string(),
    from: z.number().int(),
    to: z.number().int(),
  }),
  z.object({ kind: z.literal('skills_reordered') }),
]);
export type EvalConfigChange = z.infer<typeof EvalConfigChange>;

export const EvalCaseRef = z.object({ case_id: z.string(), name: z.string() });
export type EvalCaseRef = z.infer<typeof EvalCaseRef>;

/** `base` is the older run. Metrics are null when no case is common to both runs. */
export const EvalComparison = z.object({
  base: EvalRunRecord,
  target: EvalRunRecord,
  common_cases: z.number().int(),
  dataset_mismatch: z.boolean(),
  base_metrics: EvalMetrics.nullable(),
  target_metrics: EvalMetrics.nullable(),
  /** Percentage points: 4 means 4 pt. */
  deltas_pp: EvalMetrics.nullable(),
  cost_delta_usd: z.number().nullable(),
  base_prompt: z.string(),
  target_prompt: z.string(),
  config_changes: z.array(EvalConfigChange),
  regressed: z.array(EvalCaseRef),
  fixed: z.array(EvalCaseRef),
});
export type EvalComparison = z.infer<typeof EvalComparison>;

// ---- Dashboards ----

/** A metric that fell by `drop` percentage points against the previous run. */
export const EvalAlert = z.object({
  metric: EvalMetricName,
  drop: z.number(),
  agent_version: z.number().int(),
});
export type EvalAlert = z.infer<typeof EvalAlert>;

export const EvalTrendPoint = z.object({
  run_id: z.string(),
  ran_at: z.string(),
  status: EvalRunStatus,
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  model: z.string(),
  agent_version: z.number().int(),
  dataset_version: z.number().int(),
  cost_usd: z.number().nullable(),
  trials: z.number().int(),
});
export type EvalTrendPoint = z.infer<typeof EvalTrendPoint>;

export const EvalAgentDashboard = z.object({
  agent: z.object({
    id: z.string(),
    name: z.string(),
    provider: z.string(),
    model: z.string(),
    enabled: z.boolean(),
  }),
  active_cases: z.number().int(),
  running: EvalRunRecord.nullable(),
  /** Newest completed or partial run, regardless of the period. */
  latest: EvalRunRecord.nullable(),
  deltas_pp: EvalMetrics.nullable(),
  alerts: z.array(EvalAlert),
  /** Chronological; completed and partial runs of the period. */
  trend: z.array(EvalTrendPoint),
  /** Newest first; every set run of the period. */
  runs: z.array(EvalRunRecord),
});
export type EvalAgentDashboard = z.infer<typeof EvalAgentDashboard>;

export const EvalAgentRow = z.object({
  agent_id: z.string(),
  name: z.string(),
  model: z.string(),
  enabled: z.boolean(),
  active_cases: z.number().int(),
  running: z.boolean(),
  latest: EvalRunRecord.nullable(),
  /** Chronological; only runs with the latest run's dataset version. */
  recall_series: z.array(z.number()),
});
export type EvalAgentRow = z.infer<typeof EvalAgentRow>;

export const EvalDashboard = z.object({
  agents: z.array(EvalAgentRow),
  recent_runs: z.array(EvalRunRecord),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;
