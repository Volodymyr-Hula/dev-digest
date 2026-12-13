import type { CSSProperties } from "react";

const MARK_COLOR = { same: "var(--text-muted)", added: "var(--ok)", removed: "var(--crit)" } as const;
const LINE_BG = { same: "transparent", added: "var(--code-add)", removed: "var(--code-del)" } as const;

export const s = {
  section: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  legend: { display: "flex", gap: 18, fontSize: 12.5, color: "var(--text-secondary)", margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
  identical: { fontSize: 13, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  box: {
    maxHeight: 320,
    overflow: "auto",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--code-bg)",
    padding: "8px 0",
    fontSize: 12.5,
    lineHeight: 1.6,
  } satisfies CSSProperties,
  line: (type: "same" | "added" | "removed"): CSSProperties => ({
    display: "flex",
    gap: 10,
    padding: "0 14px",
    background: LINE_BG[type],
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  }),
  mark: (type: "same" | "added" | "removed"): CSSProperties => ({
    flexShrink: 0,
    width: 10,
    fontWeight: 700,
    color: MARK_COLOR[type],
  }),
  text: { flex: 1, minWidth: 0 } satisfies CSSProperties,
} as const;
