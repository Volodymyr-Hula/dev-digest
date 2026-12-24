import type { CiRunStatus } from "@devdigest/shared";

/** Text colour and background of a status; the status is always written out too. */
export const STATUS_TONES: Record<CiRunStatus, { color: string; background: string }> = {
  succeeded: { color: "var(--ok)", background: "var(--ok-bg)" },
  no_findings: { color: "var(--ok)", background: "var(--ok-bg)" },
  failed: { color: "var(--crit)", background: "var(--crit-bg)" },
  running: { color: "var(--accent-text)", background: "var(--info-bg)" },
};

export const SEVERITIES = [
  { key: "critical", color: "var(--crit)" },
  { key: "warning", color: "var(--warn)" },
  { key: "suggestion", color: "var(--sugg)" },
] as const;
