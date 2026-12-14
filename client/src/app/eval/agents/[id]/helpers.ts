/* Pure helpers shared by the agent eval dashboard components. */
import type { EvalRunRecord } from "@devdigest/shared";
import { DEFAULT_EVAL_PERIOD, EVAL_PERIODS } from "@/lib/eval-format";

export type EvalPeriod = (typeof EVAL_PERIODS)[number];

/** `?days=` as one of the offered periods; missing or anything else → the default period. */
export function parseDays(raw: string | null | undefined): EvalPeriod {
  if (raw && /^\d+$/.test(raw)) {
    const n = Number(raw);
    const found = EVAL_PERIODS.find((p) => p === n);
    if (found) return found;
  }
  return DEFAULT_EVAL_PERIOD;
}

/** The query string with `key` set to `value`, or removed when `value` is null; other params stay. */
export function withParam(query: string, key: string, value: string | null): string {
  const params = new URLSearchParams(query);
  if (value === null) params.delete(key);
  else params.set(key, value);
  return params.toString();
}

/** Short local day of a run ("Dec 5") for the chart axis; the tooltip has the full time. */
export function formatRunDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Only a finished run with scores can be compared; running, failed and cancelled runs cannot. */
export function isComparable(run: Pick<EvalRunRecord, "status">): boolean {
  return run.status === "completed" || run.status === "partial";
}

/** Keeps the selected ids that are still in the list and still comparable, in selection order. */
export function pruneSelection(selected: string[], runs: Pick<EvalRunRecord, "id" | "status">[]): string[] {
  const allowed = new Set(runs.filter(isComparable).map((r) => r.id));
  return selected.filter((id) => allowed.has(id));
}

export function toggleSelection(selected: string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

/** A percentage-point drop with at most one decimal ("2", "1.5"). */
export function formatDrop(drop: number): string {
  return String(Math.round(Math.abs(drop) * 10) / 10);
}
