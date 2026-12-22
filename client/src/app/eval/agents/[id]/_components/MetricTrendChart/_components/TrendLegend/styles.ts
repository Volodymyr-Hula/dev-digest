import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 16px", fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  item: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  divider: { width: 1, height: 14, background: "var(--border-strong)" } satisfies CSSProperties,
} as const;
