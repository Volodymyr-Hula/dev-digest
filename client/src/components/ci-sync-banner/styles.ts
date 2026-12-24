import type { CSSProperties } from "react";

export const s = {
  banner: {
    padding: "10px 14px",
    marginBottom: 18,
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    fontSize: 13,
  } satisfies CSSProperties,
  title: { fontWeight: 700 } satisfies CSSProperties,
  list: { margin: "4px 0 0", paddingLeft: 18, overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
