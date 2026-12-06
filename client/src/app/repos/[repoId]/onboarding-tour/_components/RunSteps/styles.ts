import type { CSSProperties } from "react";

export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 12px",
    background: "var(--bg-primary)",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  num: { width: 18, flexShrink: 0, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  command: { display: "block", fontSize: 13.5, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  source: { marginTop: 2, fontSize: 12, color: "var(--text-muted)", overflowWrap: "anywhere" } satisfies CSSProperties,
  copy: {
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    padding: "4px 8px",
    fontSize: 12.5,
    color: "var(--text-secondary)",
    background: "transparent",
    border: "1px solid var(--border)",
    borderRadius: 6,
    cursor: "pointer",
  } satisfies CSSProperties,
} as const;
