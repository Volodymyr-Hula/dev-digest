import type { CSSProperties } from "react";

export const s = {
  content: {
    display: "flex",
    flexDirection: "column",
    gap: 24,
    padding: "20px 32px 44px",
  } satisfies CSSProperties,
} as const;
