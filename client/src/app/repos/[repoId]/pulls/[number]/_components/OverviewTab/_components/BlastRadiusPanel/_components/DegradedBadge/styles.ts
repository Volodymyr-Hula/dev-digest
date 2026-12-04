import type { CSSProperties } from "react";

export const s = {
  row: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  badge: { whiteSpace: "normal", fontWeight: 500 } satisfies CSSProperties,
} as const;
