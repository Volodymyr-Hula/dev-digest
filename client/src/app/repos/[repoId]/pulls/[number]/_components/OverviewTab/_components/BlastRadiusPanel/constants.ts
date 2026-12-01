/** How long the panel waits for a resync to advance the index state (FR-036). */
export const RESYNC_WATCH_MAX_MS = 2 * 60 * 1000;

/** Views of the blast radius. Graph is rendered by BlastGraph. */
export type BlastView = "tree" | "graph";

export const BLAST_VIEWS: readonly BlastView[] = ["tree", "graph"];

/** Views that can be selected today; the toggle shows the others disabled. */
export const ENABLED_VIEWS: readonly BlastView[] = ["tree", "graph"];
