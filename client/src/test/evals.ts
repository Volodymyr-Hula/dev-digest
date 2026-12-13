import type {
  EvalAgentDashboard,
  EvalCase,
  EvalCaseResult,
  EvalCaseSummary,
  EvalComparison,
  EvalDashboard,
  EvalRunDetail,
  EvalRunRecord,
} from "@devdigest/shared";

/** Eval fixtures; override only what a test cares about. */

export function evalCaseSummary(o: Partial<EvalCaseSummary> = {}): EvalCaseSummary {
  return {
    id: "case-1",
    owner_kind: "agent",
    owner_id: "agent-1",
    name: "stripe-key-leak",
    status: "active",
    expected_output: { type: "must_find", file: "src/config.ts", start_line: 10, end_line: 12 },
    source_finding_id: null,
    last_result: null,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-01T10:00:00.000Z",
    ...o,
  };
}

export function evalCaseResult(o: Partial<EvalCaseResult> = {}): EvalCaseResult {
  return {
    run_id: "run-1",
    case_id: "case-1",
    kind: "set",
    status: "passed",
    finished_at: "2026-12-01T10:05:00.000Z",
    error: null,
    stale: false,
    case_name: "stripe-key-leak",
    input_diff: "--- a/src/config.ts\n+++ b/src/config.ts\n@@ -10,1 +10,2 @@\n   a\n+  stripeKey: 'sk_live'\n",
    input_meta: { title: null, body: null },
    expected_output: { type: "must_find", file: "src/config.ts", start_line: 10, end_line: 12 },
    trials: [
      {
        index: 0,
        passed: true,
        findings: [
          {
            file: "src/config.ts",
            start_line: 11,
            end_line: 11,
            severity: "BLOCKER",
            category: "security",
            title: "Hard-coded key",
            rationale: "A live key is committed.",
            outcome: "matched",
            drop_reason: null,
          },
        ],
        error: null,
        duration_ms: 1200,
        cost_usd: 0.004,
      },
    ],
    duration_ms: 1200,
    cost_usd: 0.004,
    ...o,
  };
}

export function evalCase(o: Partial<EvalCase> = {}): EvalCase {
  return {
    ...evalCaseSummary(),
    input_diff: "--- a/src/config.ts\n+++ b/src/config.ts\n@@ -10,1 +10,2 @@\n   a\n+  stripeKey: 'sk_live'\n",
    input_meta: { title: null, body: null },
    notes: null,
    last_result: null,
    ...o,
  };
}

export function evalRunRecord(o: Partial<EvalRunRecord> = {}): EvalRunRecord {
  return {
    id: "run-1",
    agent_id: "agent-1",
    agent_name: "Security reviewer",
    status: "completed",
    ran_at: "2026-12-01T10:00:00.000Z",
    duration_ms: 60_000,
    agent_version: 3,
    provider: "anthropic",
    model: "claude-sonnet-4",
    dataset_version: 1,
    trials: 1,
    executions_done: 4,
    executions_total: 4,
    recall: 0.8,
    precision: 0.9,
    citation_accuracy: 1,
    invalid_citations: 0,
    unlabelled: 2,
    cases_passed: 3,
    cases_scored: 4,
    cases_errored: 0,
    cases_total: 4,
    cost_usd: 0.05,
    skills_changed: false,
    error: null,
    ...o,
  };
}

export function evalRunDetail(o: Partial<EvalRunDetail> = {}): EvalRunDetail {
  return {
    ...evalRunRecord(),
    config: {
      provider: "anthropic",
      model: "claude-sonnet-4",
      strategy: "single",
      system_prompt: "You review code.",
      skills: [{ id: "skill-1", name: "owasp", version: 2, body: "Check input.", trusted: true }],
    },
    results: [evalCaseResult()],
    ...o,
  };
}

export function evalComparison(o: Partial<EvalComparison> = {}): EvalComparison {
  return {
    base: evalRunRecord({ id: "run-1", ran_at: "2026-12-01T10:00:00.000Z", agent_version: 2 }),
    target: evalRunRecord({ id: "run-2", ran_at: "2026-12-02T10:00:00.000Z", agent_version: 3, recall: 0.9 }),
    common_cases: 4,
    dataset_mismatch: false,
    base_metrics: { recall: 0.8, precision: 0.9, citation_accuracy: 1 },
    target_metrics: { recall: 0.9, precision: 0.9, citation_accuracy: 1 },
    deltas_pp: { recall: 10, precision: 0, citation_accuracy: 0 },
    cost_delta_usd: 0.01,
    base_prompt: "You review code.",
    target_prompt: "You review code carefully.",
    config_changes: [],
    regressed: [],
    fixed: [],
    ...o,
  };
}

export function evalAgentDashboard(o: Partial<EvalAgentDashboard> = {}): EvalAgentDashboard {
  const latest = evalRunRecord();
  return {
    agent: { id: "agent-1", name: "Security reviewer", provider: "anthropic", model: "claude-sonnet-4", enabled: true },
    active_cases: 4,
    running: null,
    latest,
    deltas_pp: null,
    alerts: [],
    trend: [
      {
        run_id: latest.id,
        ran_at: latest.ran_at,
        status: "completed",
        recall: latest.recall,
        precision: latest.precision,
        citation_accuracy: latest.citation_accuracy,
        model: latest.model,
        agent_version: latest.agent_version,
        dataset_version: latest.dataset_version,
        cost_usd: latest.cost_usd,
        trials: latest.trials,
      },
    ],
    runs: [latest],
    ...o,
  };
}

export function evalDashboard(o: Partial<EvalDashboard> = {}): EvalDashboard {
  const latest = evalRunRecord();
  return {
    agents: [
      {
        agent_id: "agent-1",
        name: "Security reviewer",
        model: "claude-sonnet-4",
        enabled: true,
        active_cases: 4,
        running: false,
        latest,
        recall_series: [0.6, 0.7, 0.8],
      },
    ],
    recent_runs: [latest],
    ...o,
  };
}
