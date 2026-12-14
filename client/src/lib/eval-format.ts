/* eval-format.ts — display helpers and limits shared by the eval screens. */
import { ApiError } from "./api";
import { NO_DATA } from "./format";
import type { EvalMetricName } from "@devdigest/shared";

/** The three scored metrics, in display order. */
export const METRICS: readonly EvalMetricName[] = ["recall", "precision", "citation_accuracy"];

/** Periods of the agent dashboard, in days. */
export const EVAL_PERIODS = [7, 30, 90] as const;
export const DEFAULT_EVAL_PERIOD = 30;

/** Trials per case in one run. */
export const MIN_EVAL_TRIALS = 1;
export const MAX_EVAL_TRIALS = 5;
export const DEFAULT_EVAL_TRIALS = 1;

/** Same limit as the API (`MAX_CASE_DIFF_BYTES`), checked here too: a body over 1 MiB never reaches it. */
export const MAX_CASE_DIFF_BYTES = 200 * 1024;

export function isDiffTooLarge(diff: string): boolean {
  return new TextEncoder().encode(diff).length > MAX_CASE_DIFF_BYTES;
}

/** Local date-time of a run; the raw value when it does not parse. */
export function formatRunTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** Share of finished executions as a whole percent, clamped to 0..100; no total → 0. */
export function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round(Math.max(0, Math.min(1, done / total)) * 100);
}

/** A 0..1 metric as a whole percent ("82%"); no value renders as an em dash. */
export function formatMetric(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return NO_DATA;
  return `${Math.round(v * 100)}%`;
}

/** A delta in percentage points: "+4 pt", "−2 pt" (U+2212), "0 pt"; at most one decimal; null → null. */
export function formatDeltaPp(v: number | null | undefined): string | null {
  if (v == null || !Number.isFinite(v)) return null;
  const abs = Math.round(Math.abs(v) * 10) / 10;
  if (abs === 0) return "0 pt";
  return `${v > 0 ? "+" : "−"}${abs} pt`;
}

/** The invalid form field named by a rejected save (`ApiError.details.field`), if any. */
export function evalFieldError(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const details = err.details;
  if (typeof details !== "object" || details === null) return null;
  const field = (details as { field?: unknown }).field;
  return typeof field === "string" && field ? field : null;
}
