/* Multi-Agent Review fixtures; override only what a test cares about.
   FindingRecord builder: `finding` (re-exported from ./findings). */
import type {
  Agent,
  AgentColumn,
  AgentRunEstimate,
  Conflict,
  ConflictTake,
  MultiAgentRun,
} from "@devdigest/shared";

export { finding } from "./findings";

export function makeAgent(o: Partial<Agent> & Pick<Agent, "id">): Agent {
  return {
    name: `Agent ${o.id}`,
    description: `Description of ${o.id}`,
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "Review the diff.",
    enabled: true,
    version: 1,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
    skill_count: 0,
    ...o,
  };
}

export function makeEstimate(
  o: Partial<AgentRunEstimate> & Pick<AgentRunEstimate, "agent_id">,
): AgentRunEstimate {
  return { avg_duration_ms: 8200, avg_cost_usd: 0.06, sample_size: 10, ...o };
}

/** Done by default; a column that is not done carries no result (contract `AgentColumn`). */
export function makeColumn(o: Partial<AgentColumn> & Pick<AgentColumn, "run_id">): AgentColumn {
  const done = (o.status ?? "done") === "done";
  return {
    agent_id: `agent-${o.run_id}`,
    agent_name: `Agent ${o.run_id}`,
    provider: "openai",
    model: "gpt-4.1",
    status: "done",
    error: null,
    verdict: done ? "comment" : null,
    score: done ? 80 : null,
    summary: done ? "Looks reasonable." : null,
    duration_ms: done ? 8200 : null,
    cost_usd: done ? 0.06 : null,
    findings: [],
    ...o,
  };
}

/** One agent run's stance in a location group. */
export function makeTake(
  column: AgentColumn,
  verdict: ConflictTake["verdict"],
  findingIds: string[] = [],
): ConflictTake {
  return {
    run_id: column.run_id,
    agent_id: column.agent_id,
    persona: column.agent_name,
    verdict,
    finding_ids: findingIds,
  };
}

export function makeConflict(o: Partial<Conflict> = {}): Conflict {
  return {
    file: "src/app.ts",
    start_line: 10,
    end_line: 10,
    title: "Contested line",
    is_conflict: true,
    takes: [],
    ...o,
  };
}

export function makeRun(o: Partial<MultiAgentRun> = {}): MultiAgentRun {
  const columns = o.columns ?? [];
  return {
    id: "run-1",
    pr_id: "pr-482",
    pr_number: 482,
    pr_title: "Add rate limiting",
    head_sha: "abc1234",
    ran_at: "2026-12-24T10:00:00Z",
    agent_count: columns.length,
    total_duration_ms: 8200,
    total_cost_usd: 0.18,
    conflicts: [],
    ...o,
    columns,
  };
}
