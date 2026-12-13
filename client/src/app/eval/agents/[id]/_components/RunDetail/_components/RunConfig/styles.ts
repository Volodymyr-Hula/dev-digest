import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  facts: { display: "flex", flexWrap: "wrap", gap: "8px 24px", margin: 0 } satisfies CSSProperties,
  fact: { display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  term: { fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", letterSpacing: "0.03em", margin: 0 } satisfies CSSProperties,
  value: { fontSize: 13.5, margin: 0 } satisfies CSSProperties,
  heading: { fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 6 } satisfies CSSProperties,
  pre: {
    margin: 0,
    padding: "10px 12px",
    maxHeight: 260,
    overflow: "auto",
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    fontSize: 12.5,
    lineHeight: 1.55,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  skills: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  summary: { cursor: "pointer", fontSize: 13.5, display: "flex", gap: 8, alignItems: "center" } satisfies CSSProperties,
  untrusted: { fontSize: 11.5, color: "var(--warn)", fontWeight: 600 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
