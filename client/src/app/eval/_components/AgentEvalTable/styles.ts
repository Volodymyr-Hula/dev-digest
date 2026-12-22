import type { CSSProperties } from "react";

export const s = {
  wrap: {
    border: "1px solid var(--border)",
    borderRadius: 9,
    background: "var(--bg-elevated)",
    overflowX: "auto",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 } satisfies CSSProperties,
  th: {
    textAlign: "left",
    padding: "10px 14px",
    fontSize: 11.5,
    fontWeight: 700,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  row: { cursor: "pointer", borderTop: "1px solid var(--border)" } satisfies CSSProperties,
  td: { padding: "12px 14px", verticalAlign: "middle", whiteSpace: "nowrap" } satisfies CSSProperties,
  nameCell: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } satisfies CSSProperties,
  link: { fontWeight: 600, fontSize: 14, color: "var(--text-primary)" } satisfies CSSProperties,
  muted: { color: "var(--text-muted)" } satisfies CSSProperties,
  metric: (color: string): CSSProperties => ({ color, fontWeight: 600 }),
} as const;
