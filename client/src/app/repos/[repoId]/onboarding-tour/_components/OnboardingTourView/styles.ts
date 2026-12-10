import type { CSSProperties } from "react";

export const s = {
  page: { padding: "24px 32px 40px", display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  layout: { display: "grid", gridTemplateColumns: "200px minmax(0, 1fr)", gap: 32, alignItems: "start" } satisfies CSSProperties,
  cards: { display: "flex", flexDirection: "column", gap: 16, minWidth: 0 } satisfies CSSProperties,
} as const;
