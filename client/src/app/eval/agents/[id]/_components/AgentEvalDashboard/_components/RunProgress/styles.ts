import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", alignItems: "center", gap: 12, minWidth: 220 } satisfies CSSProperties,
  text: { fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" } satisfies CSSProperties,
  bar: { flex: 1, minWidth: 80 } satisfies CSSProperties,
} as const;
