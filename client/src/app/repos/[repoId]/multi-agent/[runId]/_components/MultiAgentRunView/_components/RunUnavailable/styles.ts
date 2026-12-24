import type { CSSProperties } from "react";

export const s = {
  link: {
    display: "inline-block",
    marginTop: 12,
    color: "var(--accent-text)",
    textDecoration: "underline",
  } satisfies CSSProperties,
  loading: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
    padding: "28px 32px",
  } satisfies CSSProperties,
} as const;
