import type { EvalAgentRow } from "@devdigest/shared";

/** Agents "Run all agents" starts: enabled, with active cases and no run in progress. */
export function eligibleAgents(agents: EvalAgentRow[]): EvalAgentRow[] {
  return agents.filter((a) => a.enabled && a.active_cases > 0 && !a.running);
}
