import type { CSSProperties } from "react";

/** Co-located styles for ExpectationFields. */
export const s = {
  lines: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 } satisfies CSSProperties,
  wholeDiff: { marginBottom: 20 } satisfies CSSProperties,
} as const;
