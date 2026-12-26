/* Pure helpers shared by the components of the multi-agent results page. */
import type { AgentRunStatus, Severity } from "@devdigest/shared";

export const isActive = (status: AgentRunStatus): boolean =>
  status === "queued" || status === "running";

/** `runs` message key of a severity name. */
export const severityKey = (severity: Severity) => `severity.${severity.toLowerCase()}`;

/** Configure run screen, with the PR selected when its number is known. */
export const configureHref = (repoId: string, prNumber?: number): string =>
  `/repos/${repoId}/multi-agent${prNumber == null ? "" : `?pr=${prNumber}`}`;
