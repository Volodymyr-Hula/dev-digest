import type { CSSProperties } from "react";

export const s = {
  body: { display: "flex", flexDirection: "column", gap: 22, padding: "18px 24px" } satisfies CSSProperties,
  loading: { display: "flex", flexDirection: "column", gap: 14, padding: "18px 24px" } satisfies CSSProperties,
  facts: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
    gap: "10px 20px",
    margin: 0,
  } satisfies CSSProperties,
  fact: { display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  term: { fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", letterSpacing: "0.03em", margin: 0 } satisfies CSSProperties,
  value: { fontSize: 13.5, margin: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  progress: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  error: {
    padding: "10px 14px",
    border: "1px solid var(--crit)",
    background: "var(--crit-bg)",
    borderRadius: 8,
    fontSize: 13.5,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  mark: { fontSize: 12, color: "var(--warn)", fontWeight: 600 } satisfies CSSProperties,
  results: { display: "flex", flexDirection: "column", gap: 10, listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
