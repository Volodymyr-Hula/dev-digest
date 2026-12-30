/** Which agents are ticked in the run picker and on the Configure run screen. */
import type { Agent } from "@devdigest/shared";

/** The default ticks: exactly the enabled agents. */
export function enabledIds(agents: Pick<Agent, "id" | "enabled">[]): string[] {
  return agents.filter((a) => a.enabled).map((a) => a.id);
}

/** Tick an unticked id, untick a ticked one. Returns a new array. */
export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}
