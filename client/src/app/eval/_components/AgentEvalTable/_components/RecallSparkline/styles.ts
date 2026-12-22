import type { CSSProperties } from "react";

export const s = {
  svg: { display: "block", overflow: "visible" } satisfies CSSProperties,
  empty: { color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
