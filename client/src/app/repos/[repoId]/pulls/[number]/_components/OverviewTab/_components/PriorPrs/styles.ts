import type { CSSProperties } from "react";

export const s = {
  panel: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  } satisfies CSSProperties,
  notice: {
    padding: "10px 12px",
    borderRadius: 7,
    border: "1px solid var(--border)",
    background: "var(--warn-bg)",
    color: "var(--text-secondary)",
    fontSize: 13,
    lineHeight: 1.5,
  } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10, margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
  item: { display: "flex", flexDirection: "column", gap: 3 } satisfies CSSProperties,
  titleRow: { display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", fontSize: 13.5 } satisfies CSSProperties,
  number: { color: "var(--text-muted)" } satisfies CSSProperties,
  numberLink: { color: "var(--accent-text)", textDecoration: "none" } satisfies CSSProperties,
  title: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  files: { fontSize: 12, color: "var(--text-muted)", wordBreak: "break-all" } satisfies CSSProperties,
} as const;
