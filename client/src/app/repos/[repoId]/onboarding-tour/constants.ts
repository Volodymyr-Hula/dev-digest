/** Section card ids in display order — also the URL fragments (`#run-locally`) and `sections.*` message keys. */
export const SECTION_IDS = [
  "architecture",
  "critical-paths",
  "run-locally",
  "reading-path",
  "first-tasks",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** How long a copy control shows "Copied". */
export const COPIED_MS = 2000;

/** Where "Start indexing" points: the repo's PR list (no standalone indexing control exists). */
export const INDEX_LINK_HREF = "/repos/:repoId/pulls";
