import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 14, marginTop: 24 },
  totals: { display: "flex", flexDirection: "column", gap: 3, fontSize: 12.5, color: "var(--text-muted)" },
  partial: { color: "var(--warn)" },
} satisfies Record<string, CSSProperties>;
