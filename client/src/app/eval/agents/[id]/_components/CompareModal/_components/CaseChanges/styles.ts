import type { CSSProperties } from "react";

export const s = {
  section: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-surface)",
    padding: "12px 16px",
    display: "flex",
    flexDirection: "column",
    gap: 6,
  } satisfies CSSProperties,
  title: { fontSize: 13, fontWeight: 700, color: "var(--text-primary)", margin: 0 } satisfies CSSProperties,
  hint: { fontSize: 12.5, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  list: { margin: "4px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 3, fontSize: 13, color: "var(--text-primary)" } satisfies CSSProperties,
  none: { fontSize: 13, color: "var(--text-secondary)", margin: "4px 0 0" } satisfies CSSProperties,
} as const;
