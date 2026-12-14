/* Project Context — /repos/:repoId/context. Thin Server Component; the view lives
   in _components/ProjectContextView (spec: specs/project-context.md, US-07). */
import { ProjectContextView } from "./_components/ProjectContextView";

export default function ProjectContextPage() {
  return <ProjectContextView />;
}
