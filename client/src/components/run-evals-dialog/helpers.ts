/** Agent executions of one confirmed run: every active case of every listed agent, once per trial. */
export function totalExecutions(agents: { activeCases: number }[], trials: number): number {
  return agents.reduce((sum, a) => sum + a.activeCases, 0) * trials;
}
