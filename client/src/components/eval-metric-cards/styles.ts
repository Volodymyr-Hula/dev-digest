import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 10 } as CSSProperties,
  caption: { fontSize: 12, color: "var(--text-muted)" } as CSSProperties,
  grid: { display: "flex", gap: 12, flexWrap: "wrap" } as CSSProperties,
  card: {
    flex: "1 1 150px",
    minWidth: 150,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
    padding: 16,
    display: "flex",
    flexDirection: "column",
    gap: 8,
  } as CSSProperties,
  label: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-muted)",
    letterSpacing: "0.03em",
  } as CSSProperties,
  value: { fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" } as CSSProperties,
  delta: (color: string): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 3,
    fontSize: 12.5,
    fontWeight: 600,
    color,
  }),
  note: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12.5,
    color: "var(--warn)",
  } as CSSProperties,
};
