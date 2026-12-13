import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 } satisfies CSSProperties,
  panel: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-surface)",
    padding: "12px 16px",
  } satisfies CSSProperties,
  heading: { fontSize: 13, fontWeight: 700, color: "var(--text-primary)", margin: "0 0 10px" } satisfies CSSProperties,
  list: { display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 16px", margin: 0, fontSize: 13 } satisfies CSSProperties,
  term: { color: "var(--text-muted)" } satisfies CSSProperties,
  value: { margin: 0, color: "var(--text-primary)", wordBreak: "break-word" } satisfies CSSProperties,
} as const;
