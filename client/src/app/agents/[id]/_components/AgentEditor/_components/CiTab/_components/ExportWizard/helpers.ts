import { parse } from "yaml";

/** The parser's message when `text` is not valid YAML, else null. */
export function yamlError(text: string): string | null {
  try {
    parse(text);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** The shared workflow has one `review-` job per agent installed in the repository. */
export function hasOtherAgents(workflow: string | null | undefined): boolean {
  if (!workflow) return false;
  try {
    const jobs = (parse(workflow) as { jobs?: Record<string, unknown> } | null)?.jobs ?? {};
    return Object.keys(jobs).filter((id) => id.startsWith("review-")).length > 1;
  } catch {
    return false;
  }
}
