/* Multi-Agent Review, Configure run — /repos/:repoId/multi-agent (?pr=<number>). Thin Server
   Component; the view lives in _components/ConfigureRunView
   (spec: specs/multi-agent-review.md, US-02). */
import { ConfigureRunView } from "./_components/ConfigureRunView";

export default function MultiAgentConfigurePage() {
  return <ConfigureRunView />;
}
