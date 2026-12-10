import type { CSSProperties } from "react";

export const s = {
  metaRow: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  missing: { marginTop: 6, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
