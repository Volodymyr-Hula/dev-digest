import type { CSSProperties } from "react";

export const s = {
  page: { padding: "24px 32px 40px", maxWidth: 1240, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  back: {
    alignSelf: "flex-start",
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    fontSize: 14,
    color: "var(--text-secondary)",
    textDecoration: "none",
  } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", flexWrap: "wrap", gap: 16 } satisfies CSSProperties,
  titleBox: { flex: 1, minWidth: 240, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  titleRow: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12 } satisfies CSSProperties,
  h1: { fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", margin: 0 } satisfies CSSProperties,
  sub: { fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 } satisfies CSSProperties,
  periodBox: { width: 130 } satisfies CSSProperties,
  noCases: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, fontSize: 13.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  link: { color: "var(--accent)" } satisfies CSSProperties,
  banners: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  loading: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
} as const;
