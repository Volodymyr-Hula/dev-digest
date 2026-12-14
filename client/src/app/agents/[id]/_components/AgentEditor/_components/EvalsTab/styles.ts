import type { CSSProperties } from "react";

/** Co-located styles for the agent EvalsTab. */
export const s = {
  wrap: { maxWidth: 1000, display: "flex", flexDirection: "column", gap: 28 } satisfies CSSProperties,
  metrics: { display: "flex", flexDirection: "column" } satisfies CSSProperties,
  dashboardLink: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  casesHeader: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700, flex: 1 } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-muted)", margin: "8px 0 0", textAlign: "right" } satisfies CSSProperties,
  progress: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    marginTop: 14,
    padding: "10px 14px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  progressText: { fontSize: 13, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  progressBar: { flex: 1 } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10, marginTop: 14 } satisfies CSSProperties,
} as const;
