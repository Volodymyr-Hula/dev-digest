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
  icon: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  pathCell: { flex: "0 1 45%", minWidth: 0 } satisfies CSSProperties,
  reason: { flex: 1, minWidth: 0, fontSize: 13.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  open: {
    flexShrink: 0,
    padding: "4px 10px",
    fontSize: 12.5,
    fontWeight: 500,
    color: "var(--text-primary)",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    borderRadius: 6,
    textDecoration: "none",
  } satisfies CSSProperties,
} as const;
