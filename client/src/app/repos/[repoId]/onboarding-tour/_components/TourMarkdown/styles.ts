import type { CSSProperties } from "react";

export const s = {
  root: { fontSize: 14.5, lineHeight: 1.6, color: "var(--text-secondary)" } satisfies CSSProperties,
  paragraph: { margin: "0 0 10px" } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
} as const;
