import type { CSSProperties } from "react";

export const s = {
  page: { padding: "24px 32px 44px", maxWidth: 1200, margin: "0 auto" } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", gap: 14, marginBottom: 24 } satisfies CSSProperties,
  headerText: { flex: 1 } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 4 } satisfies CSSProperties,
  runAll: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, maxWidth: 320 } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)", textAlign: "right" } satisfies CSSProperties,
  section: { marginBottom: 28 } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  failures: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    padding: "10px 14px",
    marginBottom: 20,
    borderRadius: 8,
    border: "1px solid var(--crit)",
    background: "var(--crit-bg)",
    color: "var(--crit)",
    fontSize: 13,
  } satisfies CSSProperties,
  failuresTitle: { fontWeight: 700 } satisfies CSSProperties,
  failuresList: { margin: 0, paddingLeft: 18 } satisfies CSSProperties,
} as const;
