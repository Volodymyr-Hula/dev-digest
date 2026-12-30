import type { CSSProperties } from "react";

export const s = {
  row: { padding: "6px 10px" },
  content: { display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0 },
  icon: { color: "var(--text-muted)", flexShrink: 0 },
  name: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 13,
    fontWeight: 500,
    color: "var(--text-primary)",
  },
  disabled: {
    flexShrink: 0,
    padding: "0 6px",
    fontSize: 11,
    color: "var(--text-muted)",
    border: "1px solid var(--border)",
    borderRadius: 4,
  },
  estimate: { marginLeft: "auto", flexShrink: 0, fontSize: 11.5, color: "var(--text-muted)" },
} satisfies Record<string, CSSProperties>;
