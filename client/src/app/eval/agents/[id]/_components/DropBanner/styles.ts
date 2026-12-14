import type { CSSProperties } from "react";

export const s = {
  root: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    borderRadius: 8,
    fontSize: 13.5,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  icon: { color: "var(--warn)", flexShrink: 0 } satisfies CSSProperties,
  text: { flex: 1 } satisfies CSSProperties,
} as const;
