import type { CSSProperties } from "react";

export const s = {
  root: (leftPct: number, side: "left" | "right"): CSSProperties => ({
    position: "absolute",
    top: 0,
    ...(side === "left" ? { left: `${leftPct}%` } : { right: `${100 - leftPct}%` }),
    zIndex: 5,
    pointerEvents: "none",
    minWidth: 200,
    maxWidth: 280,
    background: "var(--bg-surface)",
    border: "1px solid var(--border-strong)",
    borderRadius: 8,
    boxShadow: "var(--shadow-modal)",
    padding: "10px 12px",
    fontSize: 12.5,
  }),
  time: { fontWeight: 700, marginBottom: 6 } satisfies CSSProperties,
  list: { display: "grid", gridTemplateColumns: "auto 1fr", gap: "3px 12px", margin: 0 } satisfies CSSProperties,
  term: { color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  value: { margin: 0, textAlign: "right", overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
