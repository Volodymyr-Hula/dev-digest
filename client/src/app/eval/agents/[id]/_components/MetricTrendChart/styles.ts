import type { CSSProperties } from "react";

export const s = {
  card: {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 12,
    padding: "18px 20px 14px",
    display: "flex",
    flexDirection: "column",
    gap: 6,
  } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", flexWrap: "wrap", gap: 12 } satisfies CSSProperties,
  title: { flex: 1, minWidth: 160 } satisfies CSSProperties,
  scroller: { overflowX: "auto" } satisfies CSSProperties,
  frame: { position: "relative", minWidth: 520 } satisfies CSSProperties,
  svg: { display: "block", width: "100%", height: "auto", overflow: "visible" } satisfies CSSProperties,
  axisText: { fontSize: 11, fill: "var(--text-muted)" } satisfies CSSProperties,
  breakText: { fontSize: 11, fill: "var(--text-secondary)", fontWeight: 600 } satisfies CSSProperties,
  emptyText: { fontSize: 13, fill: "var(--text-muted)" } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  band: (active: boolean): CSSProperties => ({
    fill: active ? "var(--bg-hover)" : "transparent",
    opacity: active ? 0.6 : 1,
    outline: "none",
    cursor: "crosshair",
  }),
} as const;
