import type { CSSProperties } from "react";

export const s = {
  grid: {
    display: "grid",
    gridAutoFlow: "column",
    gridAutoColumns: "minmax(240px, 1fr)",
    gap: 12,
    overflowX: "auto",
  } satisfies CSSProperties,
} as const;
