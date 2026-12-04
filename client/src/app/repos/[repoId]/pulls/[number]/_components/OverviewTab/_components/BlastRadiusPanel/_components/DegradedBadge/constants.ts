import type { BlastDegradedReason } from "@devdigest/shared";

/** Reasons a resync can fix; flag_off and repo_too_large cannot be fixed from the UI. */
export const RESYNCABLE_REASONS: readonly BlastDegradedReason[] = [
  "index_partial",
  "index_failed",
  "no_data",
];
