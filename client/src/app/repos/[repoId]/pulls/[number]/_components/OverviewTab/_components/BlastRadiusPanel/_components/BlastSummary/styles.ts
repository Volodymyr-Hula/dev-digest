import type { CSSProperties } from "react";

export const s = {
  row: {
    display: "flex",
    alignItems: "center",
    gap: 18,
    flexWrap: "wrap",
    margin: 0,
    padding: 0,
    listStyle: "none",
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  value: { fontWeight: 700, color: "var(--text-primary)", marginRight: 5 } satisfies CSSProperties,
} as const;
