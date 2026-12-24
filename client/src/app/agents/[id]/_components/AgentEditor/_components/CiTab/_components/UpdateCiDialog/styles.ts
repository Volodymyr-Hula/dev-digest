import type { CSSProperties } from "react";

export const s = {
  body: { padding: "18px 24px", display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  item: { border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px" } satisfies CSSProperties,
  itemHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 } satisfies CSSProperties,
  outcome: { display: "flex", gap: 10, marginTop: 6, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  failed: { marginTop: 6, fontSize: 13, color: "var(--crit)", overflowWrap: "anywhere" } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 } satisfies CSSProperties,
  link: { color: "var(--accent-text)" } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 10 } satisfies CSSProperties,
} as const;
