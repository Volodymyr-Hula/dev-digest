import type { CSSProperties } from "react";

export const s = {
  root: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
    gap: 8,
    padding: "48px 28px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 10,
  } satisfies CSSProperties,
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 10,
    display: "grid",
    placeItems: "center",
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
    marginBottom: 8,
  } satisfies CSSProperties,
  title: { fontSize: 16, fontWeight: 650, color: "var(--text-primary)" } satisfies CSSProperties,
  body: { margin: 0, fontSize: 14, color: "var(--text-secondary)", maxWidth: 420, lineHeight: 1.5 } satisfies CSSProperties,
  list: {
    margin: "4px 0 12px",
    padding: 0,
    listStyle: "none",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    fontSize: 14,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
} as const;
