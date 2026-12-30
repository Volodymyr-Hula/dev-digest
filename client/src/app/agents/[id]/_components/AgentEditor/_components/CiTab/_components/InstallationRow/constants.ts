import type { CiRunStatus } from "@devdigest/shared";

export const STATUS_COLORS: Record<CiRunStatus, string> = {
  succeeded: "var(--ok)",
  no_findings: "var(--ok)",
  failed: "var(--crit)",
  running: "var(--accent)",
};
