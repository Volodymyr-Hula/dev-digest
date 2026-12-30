import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  list: {
    display: "flex",
    gap: 6,
    overflowX: "auto",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  tab: (selected: boolean): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
    padding: "8px 14px",
    border: "none",
    background: "none",
    boxShadow: selected ? "inset 0 -2px 0 var(--accent)" : "none",
    color: selected ? "var(--text-primary)" : "var(--text-muted)",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  }),
  name: {
    maxWidth: 220,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  badge: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  panel: { maxWidth: 760 } satisfies CSSProperties,
} as const;
