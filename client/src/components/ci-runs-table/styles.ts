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
    padding: "10px 12px",
    fontSize: 11.5,
    fontWeight: 700,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  row: { borderTop: "1px solid var(--border)" } satisfies CSSProperties,
  td: { padding: "11px 12px", verticalAlign: "middle", whiteSpace: "nowrap" } satisfies CSSProperties,
  statusCell: { padding: "11px 12px", verticalAlign: "middle", minWidth: 110, maxWidth: 240 } satisfies CSSProperties,
  status: {
    display: "inline-block",
    padding: "2px 8px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  reason: {
    display: "block",
    marginTop: 4,
    fontSize: 12,
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  findings: { display: "flex", flexDirection: "column", gap: 2, fontSize: 12 } satisfies CSSProperties,
  link: { fontWeight: 600, color: "var(--accent-text)" } satisfies CSSProperties,
} as const;
