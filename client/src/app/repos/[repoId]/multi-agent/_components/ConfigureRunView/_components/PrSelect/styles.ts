import type { CSSProperties } from "react";

export const s = {
  root: { maxWidth: 460 },
  empty: { margin: "8px 0 0", fontSize: 13, color: "var(--text-muted)" },
} satisfies Record<string, CSSProperties>;
