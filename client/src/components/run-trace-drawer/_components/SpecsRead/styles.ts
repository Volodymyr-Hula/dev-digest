import type { CSSProperties } from "react";

export const s = {
  none: { color: "var(--text-muted)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 4, minWidth: 0 } satisfies CSSProperties,
  item: { display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" } satisfies CSSProperties,
  path: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  tokens: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  status: { fontSize: 12, fontWeight: 600, color: "var(--warn)" } satisfies CSSProperties,
};
