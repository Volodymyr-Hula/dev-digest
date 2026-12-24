import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 22 } satisfies CSSProperties,
  group: { display: "flex", flexDirection: "column", gap: 10, border: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  legend: { fontSize: 13, fontWeight: 700, marginBottom: 10 } satisfies CSSProperties,
  option: { display: "flex", alignItems: "center", gap: 10, fontSize: 14, cursor: "pointer" } satisfies CSSProperties,
  name: { fontSize: 14, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  desc: { fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  note: { border: "1px solid var(--border)", borderRadius: 10, padding: 14 } satisfies CSSProperties,
} as const;
