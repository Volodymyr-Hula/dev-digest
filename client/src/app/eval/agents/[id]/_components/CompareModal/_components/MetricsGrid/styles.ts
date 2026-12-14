import type { CSSProperties } from "react";
import type { DeltaDirection } from "@/app/eval/agents/[id]/_components/CompareModal/helpers";

const DIRECTION_COLOR: Record<DeltaDirection, string> = {
  up: "var(--ok)",
  down: "var(--crit)",
  flat: "var(--text-muted)",
};

export const s = {
  grid: { display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
  card: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-surface)",
    padding: "12px 14px",
    display: "flex",
    flexDirection: "column",
    gap: 6,
  } satisfies CSSProperties,
  label: {
    fontSize: 11.5,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  values: { display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: 8 } satisfies CSSProperties,
  before: { fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
  after: { fontSize: 20, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  delta: (direction: DeltaDirection | "neutral"): CSSProperties => ({
    fontSize: 12.5,
    fontWeight: 700,
    color: direction === "neutral" ? "var(--text-secondary)" : DIRECTION_COLOR[direction],
  }),
} as const;
