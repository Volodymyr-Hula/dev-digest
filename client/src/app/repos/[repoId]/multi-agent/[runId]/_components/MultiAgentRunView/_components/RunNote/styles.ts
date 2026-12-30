import type { CSSProperties } from "react";

export const s = {
  note: (failed: boolean): CSSProperties => ({
    margin: 0,
    fontSize: 13,
    lineHeight: 1.5,
    overflowWrap: "anywhere",
    color: failed ? "var(--crit)" : "var(--text-muted)",
  }),
} as const;
