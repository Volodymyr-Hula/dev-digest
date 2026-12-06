import type { CSSProperties } from "react";

export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  item: {
    padding: "12px 14px",
    background: "var(--bg-primary)",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  title: { fontSize: 14.5, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  why: { marginTop: 2, fontSize: 13.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  paths: { marginTop: 8, display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
} as const;
