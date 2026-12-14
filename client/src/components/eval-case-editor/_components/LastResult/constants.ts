import type { EvalCaseResultStatus, EvalFindingOutcome } from "@devdigest/shared";

/** Colour of each result status. */
export const STATUS_TONE: Record<EvalCaseResultStatus, string> = {
  passed: "var(--ok)",
  failed: "var(--crit)",
  errored: "var(--warn)",
};

/** Colours of each finding outcome (the label text always names the outcome too). */
export const OUTCOME_TONE: Record<EvalFindingOutcome, { color: string; bg: string }> = {
  matched: { color: "var(--ok)", bg: "var(--ok-bg)" },
  false_positive: { color: "var(--crit)", bg: "var(--crit-bg)" },
  unlabelled: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
  invalid_citation: { color: "var(--warn)", bg: "var(--warn-bg)" },
};
