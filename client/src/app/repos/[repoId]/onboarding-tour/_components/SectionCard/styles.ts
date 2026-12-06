import type { CSSProperties } from "react";

export const s = {
  card: {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 10,
    padding: "14px 16px 16px",
    scrollMarginTop: 16,
  } satisfies CSSProperties,
  heading: { margin: 0, fontSize: "inherit" } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    padding: 0,
    background: "transparent",
    border: "none",
    color: "var(--text-primary)",
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    display: "grid",
    placeItems: "center",
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
    flexShrink: 0,
  } satisfies CSSProperties,
  title: { flex: 1, fontSize: 16, fontWeight: 650, letterSpacing: "-0.01em" } satisfies CSSProperties,
  chevron: { color: "var(--text-muted)", transition: "transform .12s" } satisfies CSSProperties,
  body: { marginTop: 14 } satisfies CSSProperties,
  empty: { margin: 0, fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
