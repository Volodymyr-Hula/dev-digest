import type { CSSProperties } from "react";

export const s = {
  row: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: "12px 16px",
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12 } satisfies CSSProperties,
  toggle: {
    flex: 1,
    minWidth: 180,
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: 0,
    border: "none",
    background: "transparent",
    color: "var(--text-primary)",
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
  repo: { fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  meta: {
    display: "flex",
    flexWrap: "wrap",
    gap: 14,
    marginTop: 6,
    paddingLeft: 24,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  muted: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  link: { color: "var(--accent-text)" } satisfies CSSProperties,
  runs: { marginTop: 12, overflowX: "auto" } satisfies CSSProperties,
} as const;
