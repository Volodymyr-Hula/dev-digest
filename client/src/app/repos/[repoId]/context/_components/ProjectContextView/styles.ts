import type { CSSProperties } from "react";

/** Split layout of the Project Context page (doc list + document). */
export const s = {
  layout: { display: "flex", height: "calc(100vh - 52px)" } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0, overflow: "auto" } satisfies CSSProperties,
  content: { padding: "20px 28px 40px", maxWidth: 900, overflowWrap: "anywhere" } satisfies CSSProperties,
  state: { padding: 28 } satisfies CSSProperties,
} as const;
