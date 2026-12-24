import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  card: {
    border: "1px solid var(--accent)",
    borderRadius: 10,
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  } satisfies CSSProperties,
  cardHead: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: 8,
    display: "grid",
    placeItems: "center",
    background: "var(--bg-hover)",
    color: "var(--accent)",
  } satisfies CSSProperties,
  cardTitle: { fontSize: 15, fontWeight: 600 } satisfies CSSProperties,
  badge: { marginLeft: "auto" } satisfies CSSProperties,
  field: { display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  label: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  notice: { border: "1px solid var(--border-strong)", borderRadius: 10, padding: 16 } satisfies CSSProperties,
  noticeBody: { fontSize: 14, color: "var(--text-secondary)", margin: "6px 0 10px" } satisfies CSSProperties,
  link: { fontSize: 14, color: "var(--accent-text)" } satisfies CSSProperties,
} as const;
