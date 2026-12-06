import type { CSSProperties } from "react";

export const s = {
  nav: { position: "sticky", top: 24, alignSelf: "start" } satisfies CSSProperties,
  label: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    marginBottom: 12,
  } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  link: {
    display: "block",
    padding: "8px 14px",
    fontSize: 14,
    color: "var(--text-secondary)",
    textDecoration: "none",
    borderLeft: "2px solid var(--border)",
  } satisfies CSSProperties,
  linkActive: {
    color: "var(--text-primary)",
    fontWeight: 600,
    borderLeft: "2px solid var(--accent)",
  } satisfies CSSProperties,
} as const;
