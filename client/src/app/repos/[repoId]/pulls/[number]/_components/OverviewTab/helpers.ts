/** Pure helpers of the Overview tab. */
import type { FindingRecord, ReviewRecord, RunSummary } from "@devdigest/shared";

export interface VerdictReview {
  review: ReviewRecord;
  /** The agent_runs row behind the review (cost + tokens); null when it isn't in the run history. */
  run: RunSummary | null;
}

/**
 * The newest review that carries a verdict, with its run row. "Newest" is by
 * `created_at`; on a tie the earlier entry wins (the API lists newest first).
 */
export function selectLatestVerdictReview(reviews: ReviewRecord[], runs: RunSummary[]): VerdictReview | null {
  let latest: ReviewRecord | null = null;
  for (const r of reviews) {
    if (!r.verdict) continue;
    if (!latest || Date.parse(r.created_at) > Date.parse(latest.created_at)) latest = r;
  }
  if (!latest) return null;
  const runId = latest.run_id;
  return { review: latest, run: runId ? (runs.find((x) => x.run_id === runId) ?? null) : null };
}

/** Open CRITICAL findings — the verdict banner's "blockers". */
export function countBlockers(findings: FindingRecord[]): number {
  return findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length;
}
