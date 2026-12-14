/* Agent eval dashboard — /eval/agents/:id. Thin Server Component; the page (URL state, data hooks,
   states, sections) lives in _components/AgentEvalDashboard (spec: specs/agent-evals.md). */
import { AgentEvalDashboard } from "./_components/AgentEvalDashboard";

export default function AgentEvalDashboardPage() {
  return <AgentEvalDashboard />;
}
