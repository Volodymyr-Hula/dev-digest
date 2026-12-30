/** Time and cost estimates of a multi-agent run, from the per-agent estimates of past runs. */
import type { AgentRunEstimate } from "@devdigest/shared";
import { formatUsd, NO_DATA } from "./format";

/** How many agents of one run execute at the same time (mirrors the server's limit). */
export const RUN_CONCURRENCY = 4;

export interface EstimateTotals {
  /** Null when no ticked agent has a known duration. */
  durationMs: number | null;
  /** Null when no ticked agent has a known cost. */
  costUsd: number | null;
  /** True when a ticked agent lacks a duration or a cost, so a total leaves it out. */
  partial: boolean;
}

/** Duration = the longest agent or the sum spread over the slots, whichever is larger. */
export function estimateTotals(selectedIds: string[], estimates: AgentRunEstimate[]): EstimateTotals {
  const byId = new Map(estimates.map((e) => [e.agent_id, e]));
  const durations: number[] = [];
  const costs: number[] = [];
  let partial = false;
  for (const id of selectedIds) {
    const duration = byId.get(id)?.avg_duration_ms ?? null;
    const cost = byId.get(id)?.avg_cost_usd ?? null;
    if (duration != null) durations.push(duration);
    if (cost != null) costs.push(cost);
    if (duration == null || cost == null) partial = true;
  }
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  return {
    durationMs: durations.length ? Math.max(...durations, sum(durations) / RUN_CONCURRENCY) : null,
    costUsd: costs.length ? sum(costs) : null,
    partial,
  };
}

/** Display text for a duration and a cost: "8.2s" and "$0.060"; "—" for an unknown value. */
export function formatEstimate(
  durationMs: number | null | undefined,
  costUsd: number | null | undefined,
): { duration: string; cost: string } {
  return {
    duration: durationMs == null ? NO_DATA : `${(durationMs / 1000).toFixed(1)}s`,
    cost: formatUsd(costUsd),
  };
}
