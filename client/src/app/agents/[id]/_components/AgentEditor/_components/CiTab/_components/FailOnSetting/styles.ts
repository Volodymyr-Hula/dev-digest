import type { CSSProperties } from "react";

export const s = {
  wrap: { marginTop: 10, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  select: { display: "flex", flexDirection: "column", gap: 6, maxWidth: 280 } satisfies CSSProperties,
  label: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 } satisfies CSSProperties,
} as const;
