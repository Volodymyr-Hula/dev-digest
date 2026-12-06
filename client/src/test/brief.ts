/* PR Brief fixtures shared by the PrBriefSection, RiskAreas, ReviewFocus, OverviewTab and page tests. */
import type { PrBrief, PrBriefResponse, ReviewFocusItem, ReviewRecord, Risk, RunSummary } from "@devdigest/shared";

export function makeRisk(over: Partial<Risk> = {}): Risk {
  return {
    kind: "security",
    title: "Session token never expires",
    explanation: "The new token has no expiry, so a leaked token stays valid forever.",
    severity: "high",
    file_refs: ["src/auth/session.ts:12-18", "src/auth/jwt.ts"],
    ...over,
  };
}

export function makeFocus(over: Partial<ReviewFocusItem> = {}): ReviewFocusItem {
  return { file: "src/auth/session.ts", line: 12, reason: "token lifetime is set here", ...over };
}

/** A fully populated stored brief; override only what a test cares about. */
export function makeBrief(over: Partial<PrBrief> = {}): PrBrief {
  return {
    summary: "Adds rate limiting to the payments API.",
    risks: { risks: [makeRisk()] },
    review_focus: [makeFocus()],
    intent: { intent: "Protect the API from bursts", in_scope: ["limiter middleware"], out_of_scope: ["billing"] },
    blast: {
      changed_symbols: [],
      downstream: [],
      summary: "Touches the auth middleware.",
      counts: { symbols: 3, callers: 7, endpoints: 2, crons: 1 },
    },
    history: null,
    head_sha: "abc1234def5678",
    generated_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    model: "gpt-4o-mini",
    provider: "openai",
    tokens_in: 8200,
    tokens_out: 1300,
    cost_usd: 0.0123,
    missing_inputs: [],
    dropped_refs: 0,
    ...over,
  };
}

export function briefResponse(brief: PrBrief | null, stale = false): PrBriefResponse {
  return { brief, stale };
}

export function makeReview(over: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    id: "rev-1",
    pr_id: "pr-1",
    agent_id: "agent-1",
    run_id: "run-1",
    agent_name: "Security",
    kind: "review",
    verdict: "request_changes",
    summary: "Two blocking problems.",
    score: 61,
    model: "m",
    created_at: "2026-11-20T10:00:00Z",
    findings: [],
    ...over,
  };
}

export function makeRun(over: Partial<RunSummary> = {}): RunSummary {
  return {
    run_id: "run-1",
    agent_id: "agent-1",
    agent_name: "Security",
    provider: "openai",
    model: "m",
    status: "done",
    error: null,
    duration_ms: 1000,
    tokens_in: 2000,
    tokens_out: 500,
    cost_usd: 0.05,
    findings_count: 0,
    grounding: null,
    ran_at: "2026-11-20T10:00:00Z",
    score: 61,
    blockers: 0,
    ...over,
  };
}
