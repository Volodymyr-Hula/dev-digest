/* Multi-Agent Review results — /repos/:repoId/multi-agent/:runId. Thin Server Component; the
   query, URL state and views live in _components/MultiAgentRunView
   (spec: specs/multi-agent-review.md, US-04…US-06). */
import { MultiAgentRunView } from "./_components/MultiAgentRunView";

export default function MultiAgentRunPage() {
  return <MultiAgentRunView />;
}
