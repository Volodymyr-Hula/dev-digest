import type { EvalCaseResultStatus, EvalExpectation } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";

/** Message key (under `eval.evalsTab.expectation`) and values for one expectation. */
export function describeExpectation(e: EvalExpectation) {
  if ("whole_diff" in e) return { key: "must_not_flag_whole" as const, values: {} };
  return { key: e.type, values: { file: e.file, start: e.start_line, end: e.end_line } };
}

/** Colour is never the only signal: every result also has an icon and a text label. */
export const RESULT_TONES: Record<EvalCaseResultStatus, { icon: IconName; color: string }> = {
  passed: { icon: "CheckCircle", color: "var(--ok)" },
  failed: { icon: "XCircle", color: "var(--crit)" },
  errored: { icon: "AlertTriangle", color: "var(--warn)" },
};
