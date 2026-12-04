/** Prior-PR lookup caps (spec: specs/blast-radius.md FR-025, FR-046). */
export const PRIOR_PRS_MAX_FILES = 10;
export const PRIOR_PRS_COMMITS_PER_PATH = 10;
export const PRIOR_PRS_MAX_RESULTS = 10;

/** In-memory cache of a successful prior-PR result, keyed by (repoId, headSha). */
export const PRIOR_PRS_CACHE_TTL_MS = 600_000;
export const PRIOR_PRS_CACHE_MAX_ENTRIES = 100;
