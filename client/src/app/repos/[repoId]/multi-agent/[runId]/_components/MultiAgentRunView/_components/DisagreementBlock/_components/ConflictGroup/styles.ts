import type { CSSProperties } from "react";

const ellipsis: CSSProperties = {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

export const s = {
  card: {
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
    overflow: "hidden",
  } satisfies CSSProperties,
  head: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  location: { ...ellipsis, maxWidth: "50%", fontSize: 12.5 } satisfies CSSProperties,
  title: { ...ellipsis, flex: 1, fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  conflict: {
    flexShrink: 0,
    fontSize: 11,
    fontWeight: 700,
    textTransform: "uppercase",
    color: "var(--warn)",
  } satisfies CSSProperties,
  takes: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: 1,
    background: "var(--border)",
  } satisfies CSSProperties,
  take: {
    minWidth: 0,
    padding: "10px 14px",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  persona: { ...ellipsis, fontSize: 12.5, fontWeight: 600 } satisfies CSSProperties,
  verdict: (color: string): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
    fontSize: 12,
    fontWeight: 600,
    color,
  }),
  dot: (color: string): CSSProperties => ({
    width: 6,
    height: 6,
    borderRadius: 99,
    background: color,
  }),
  finding: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 4,
    minWidth: 0,
    marginTop: 10,
  } satisfies CSSProperties,
  severity: (color: string): CSSProperties => ({
    fontSize: 11,
    fontWeight: 700,
    textTransform: "uppercase",
    color,
  }),
  open: {
    ...ellipsis,
    maxWidth: "100%",
    padding: 0,
    border: "none",
    background: "none",
    textAlign: "left",
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-primary)",
    cursor: "pointer",
  } satisfies CSSProperties,
  prose: {
    maxWidth: "100%",
    fontSize: 12.5,
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
