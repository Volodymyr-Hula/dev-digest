import type { CSSProperties } from "react";

export const s = {
  stepper: { padding: "16px 24px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  stepOf: { marginTop: 10, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  body: { padding: "18px 24px" } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
} as const;
