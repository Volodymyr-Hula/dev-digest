import type { CSSProperties } from "react";

export const s = {
  bar: { display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 18 } satisfies CSSProperties,
  field: { display: "flex", flexDirection: "column", gap: 6, minWidth: 180 } satisfies CSSProperties,
  label: { fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
