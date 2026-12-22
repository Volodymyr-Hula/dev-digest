import { NO_DATA, formatUsd } from "@/lib/format";

export type DeltaDirection = "up" | "down" | "flat";

/** Direction of a delta in points, judged on the value that is shown (one decimal). */
export function deltaDirection(v: number | null | undefined): DeltaDirection | null {
  if (v == null || !Number.isFinite(v)) return null;
  const rounded = Math.round(Math.abs(v) * 10) / 10;
  if (rounded === 0) return "flat";
  return v > 0 ? "up" : "down";
}

/** Text marker of a direction; the sign in the delta text carries the same information. */
export const DIRECTION_MARK: Record<DeltaDirection, string> = { up: "▲", down: "▼", flat: "=" };

/** Signed cost difference: "+$0.020", "−$0.020" (U+2212), "$0" for no change, em dash for unknown. */
export function formatCostDelta(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return NO_DATA;
  const text = formatUsd(Math.abs(v));
  if (v === 0) return text;
  return `${v > 0 ? "+" : "−"}${text}`;
}
