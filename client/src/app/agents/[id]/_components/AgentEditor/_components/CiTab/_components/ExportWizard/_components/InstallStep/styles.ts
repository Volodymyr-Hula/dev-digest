import type { CSSProperties } from "react";

const option: CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 10,
  padding: 16,
  borderRadius: 10,
  border: "1px solid var(--border-strong)",
  cursor: "pointer",
};

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  options: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  option,
  optionActive: { ...option, border: "1px solid var(--accent)", background: "var(--accent-bg)" } satisfies CSSProperties,
  optionBody: { flex: 1, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  optionHead: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  optionTitle: { fontSize: 14, fontWeight: 600 } satisfies CSSProperties,
  badge: { marginLeft: "auto" } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 } satisfies CSSProperties,
  zipHint: { marginLeft: "auto", fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  text: { fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.5 } satisfies CSSProperties,
  success: { display: "flex", alignItems: "center", gap: 8, fontSize: 15, fontWeight: 600, color: "var(--ok)" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)", overflowWrap: "anywhere" } satisfies CSSProperties,
  docs: { fontSize: 13, color: "var(--text-muted)", textAlign: "center" } satisfies CSSProperties,
  link: { color: "var(--accent-text)" } satisfies CSSProperties,
} as const;
