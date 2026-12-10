import type { CSSProperties } from "react";

/** Co-located styles for the skill ContextTab. */
export const s = {
  wrap: { maxWidth: 900 } satisfies CSSProperties,
  serialized: { marginTop: 24 } satisfies CSSProperties,
  pre: {
    margin: 0,
    padding: "12px 14px",
    fontSize: 12,
    lineHeight: 1.6,
    color: "var(--text-primary)",
    background: "var(--code-bg)",
    border: "1px solid var(--border)",
    borderRadius: 6,
    whiteSpace: "pre-wrap",
    overflow: "auto",
  } satisfies CSSProperties,
} as const;
