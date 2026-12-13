import type { CSSProperties } from "react";

/** Co-located styles for CaseRow. */
export const s = {
  row: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    padding: "12px 16px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  name: { fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } satisfies CSSProperties,
  expectation: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  result: (color: string): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12.5,
    color,
    minWidth: 120,
  }),
  stale: { fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 4 } satisfies CSSProperties,
} as const;
