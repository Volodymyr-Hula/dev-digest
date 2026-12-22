import type { CSSProperties } from "react";

const ellipsis = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } satisfies CSSProperties;

export const s = {
  nav: {
    width: 300,
    flexShrink: 0,
    borderRight: "1px solid var(--border)",
    display: "flex",
    flexDirection: "column",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  header: { padding: "16px 16px 12px" } satisfies CSSProperties,
  h1: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  muted: { fontSize: 12, color: "var(--text-muted)", margin: "6px 0 12px" } satisfies CSSProperties,
  filter: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "6px 10px",
    borderRadius: 7,
    border: "1px solid var(--border)",
  } satisfies CSSProperties,
  icon: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    background: "transparent",
    border: "none",
    outline: "none",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  list: { flex: 1, overflow: "auto", listStyle: "none", margin: 0, padding: "0 8px 8px" } satisfies CSSProperties,
  item: (active: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 10px",
    borderRadius: 7,
    color: "var(--text-primary)",
    textDecoration: "none",
    background: active ? "var(--bg-hover)" : "transparent",
  }),
  itemText: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  name: { fontSize: 13, ...ellipsis } satisfies CSSProperties,
  dir: { fontSize: 11, color: "var(--text-muted)", ...ellipsis } satisfies CSSProperties,
  used: { fontSize: 11, color: "var(--accent)", flexShrink: 0 } satisfies CSSProperties,
  empty: { flex: 1, fontSize: 13, color: "var(--text-muted)", padding: "4px 18px" } satisfies CSSProperties,
  footer: {
    borderTop: "1px solid var(--border)",
    padding: "12px 16px",
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
} as const;
