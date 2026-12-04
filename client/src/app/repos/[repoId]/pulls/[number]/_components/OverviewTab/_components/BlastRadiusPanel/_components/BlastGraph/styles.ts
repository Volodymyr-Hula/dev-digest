import type { CSSProperties } from "react";
import type { GraphNodeKind } from "./helpers";

/** Fill/stroke per node kind: endpoints blue, crons amber, callers neutral. */
export const NODE_COLORS: Record<GraphNodeKind, { fill: string; stroke: string }> = {
  symbol: { fill: "var(--bg-hover)", stroke: "var(--text-muted)" },
  caller: { fill: "var(--bg-surface)", stroke: "var(--border)" },
  endpoint: { fill: "var(--accent-bg)", stroke: "var(--accent)" },
  cron: { fill: "var(--warn-bg)", stroke: "var(--warn)" },
};

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  scroll: { overflowX: "auto" } satisfies CSSProperties,
  svg: (width: number): CSSProperties => ({ display: "block", width: "100%", maxWidth: width, height: "auto" }),
  rect: (kind: GraphNodeKind): CSSProperties => ({
    fill: NODE_COLORS[kind].fill,
    stroke: NODE_COLORS[kind].stroke,
    strokeWidth: 1,
  }),
  text: (kind: GraphNodeKind): CSSProperties => ({
    fontSize: 12,
    fontWeight: kind === "symbol" ? 600 : 500,
    fill: kind === "caller" ? "var(--text-secondary)" : "var(--text-primary)",
    pointerEvents: "none",
  }),
  link: { cursor: "pointer" } satisfies CSSProperties,
  edge: {
    fill: "none",
    stroke: "var(--text-muted)",
    strokeWidth: 1.2,
    opacity: 0.55,
  } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: 16,
    margin: 0,
    padding: 0,
    listStyle: "none",
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  swatch: (kind: GraphNodeKind): CSSProperties => ({
    width: 12,
    height: 12,
    borderRadius: 3,
    background: NODE_COLORS[kind].fill,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderTopStyle: "solid",
    borderRightStyle: "solid",
    borderBottomStyle: "solid",
    borderLeftStyle: "solid",
    borderTopColor: NODE_COLORS[kind].stroke,
    borderRightColor: NODE_COLORS[kind].stroke,
    borderBottomColor: NODE_COLORS[kind].stroke,
    borderLeftColor: NODE_COLORS[kind].stroke,
  }),
} as const;
