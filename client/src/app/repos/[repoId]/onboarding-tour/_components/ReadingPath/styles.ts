import type { CSSProperties } from "react";

export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "flex-start", gap: 12 } satisfies CSSProperties,
  num: {
    width: 24,
    height: 24,
    borderRadius: "50%",
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
    fontSize: 12,
    fontWeight: 700,
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
  } satisfies CSSProperties,
  text: { minWidth: 0, flex: 1 } satisfies CSSProperties,
  reason: { marginTop: 2, fontSize: 13.5, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
