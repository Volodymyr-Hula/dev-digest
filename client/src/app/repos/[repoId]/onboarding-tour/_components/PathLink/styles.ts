import type { CSSProperties } from "react";

export const s = {
  path: {
    display: "block",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 13,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  link: { textDecoration: "none" } satisfies CSSProperties,
} as const;
