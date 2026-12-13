import type { IconName } from "@devdigest/ui";
import type { EvalCaseResultStatus, EvalFindingOutcome } from "@devdigest/shared";

type Tone = { color: string; bg: string; icon: IconName };

/** Colour is never the only signal: every status and outcome also has an icon and a text label. */
export const CASE_TONES: Record<EvalCaseResultStatus, Tone> = {
  passed: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  errored: { color: "var(--warn)", bg: "var(--warn-bg)", icon: "AlertTriangle" },
};

export const OUTCOME_TONES: Record<EvalFindingOutcome, Tone> = {
  matched: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
  false_positive: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  unlabelled: { color: "var(--text-secondary)", bg: "var(--bg-hover)", icon: "Info" },
  invalid_citation: { color: "var(--warn)", bg: "var(--warn-bg)", icon: "AlertTriangle" },
};
