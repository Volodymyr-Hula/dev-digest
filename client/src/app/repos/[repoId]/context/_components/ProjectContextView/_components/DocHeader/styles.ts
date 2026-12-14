import type { CSSProperties } from "react";

export const s = {
  header: { padding: "16px 28px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  path: { fontSize: 15, fontWeight: 700, overflowWrap: "anywhere" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  usage: {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px 16px",
    fontSize: 13,
    color: "var(--text-muted)",
    margin: "8px 0 0",
  } satisfies CSSProperties,
  group: { display: "inline-flex", flexWrap: "wrap", gap: "4px 10px" } satisfies CSSProperties,
  link: { color: "var(--accent)" } satisfies CSSProperties,
} as const;
