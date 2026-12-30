import type { CSSProperties } from "react";

export const s = {
  wrap: { padding: "18px 24px" } satisfies CSSProperties,
  body: { fontSize: 14, lineHeight: 1.55, color: "var(--text-secondary)", marginBottom: 18 } satisfies CSSProperties,
  actions: { display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
} as const;
