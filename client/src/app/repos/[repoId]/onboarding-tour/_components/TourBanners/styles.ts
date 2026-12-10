import type { CSSProperties } from "react";

export const s = {
  banner: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    fontSize: 13.5,
    color: "var(--text-primary)",
    background: "var(--warn-bg)",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  bannerError: { background: "var(--crit-bg)" } satisfies CSSProperties,
  icon: { flexShrink: 0, color: "var(--text-secondary)" } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0, lineHeight: 1.45 } satisfies CSSProperties,
  detail: { marginTop: 4, fontSize: 12.5, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
} as const;
