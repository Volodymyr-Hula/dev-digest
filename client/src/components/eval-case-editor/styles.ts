import type { CSSProperties } from "react";

/** Co-located styles for CaseEditor. */
export const s = {
  body: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
    alignItems: "start",
  } satisfies CSSProperties,
  form: { padding: 24, minWidth: 0 } satisfies CSSProperties,
  side: {
    padding: 24,
    minWidth: 0,
    borderLeft: "1px solid var(--border)",
    display: "flex",
    flexDirection: "column",
    gap: 20,
  } satisfies CSSProperties,
  sideHeading: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-secondary)",
    marginBottom: 8,
  } satisfies CSSProperties,
  json: {
    margin: 0,
    padding: "14px 16px",
    borderRadius: 8,
    background: "var(--bg-primary)",
    border: "1px solid var(--border)",
    fontSize: 13,
    lineHeight: 1.5,
    overflow: "auto",
    whiteSpace: "pre",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  notice: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    justifyContent: "space-between",
    padding: "10px 14px",
    borderRadius: 8,
    background: "var(--warn-bg)",
    color: "var(--text-primary)",
    fontSize: 13,
    lineHeight: 1.45,
  } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  runOnSave: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  loading: { padding: 24, display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
} as const;
