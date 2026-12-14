/** Evals module limits and tunables (SPEC-04). */

/** A case diff may be at most 200 KB (UTF-8 bytes). */
export const MAX_CASE_DIFF_BYTES = 204_800;

/** Active cases one agent may have. */
export const MAX_ACTIVE_CASES = 100;

/** Agent executions running at the same time within one run. */
export const EVAL_CONCURRENCY = 3;

/** Rows of the workspace dashboard's "recent runs" table. */
export const RECENT_RUNS_LIMIT = 20;

/** Points of an agent row's recall sparkline. */
export const RECALL_SERIES_LENGTH = 10;

/** A metric that fell by at least this many percentage points raises the drop banner. */
export const ALERT_DROP_PP = 1;

/** Stored error text is cut to this length. */
export const MAX_ERROR_CHARS = 2000;

/** `error` of a run that an earlier API process left in progress. */
export const INTERRUPTED_ERROR = 'Interrupted: the API restarted while the run was in progress';
