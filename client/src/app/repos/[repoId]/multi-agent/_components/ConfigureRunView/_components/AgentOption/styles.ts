import type { CSSProperties } from "react";

const card: CSSProperties = {
  padding: "14px 16px",
  borderRadius: 10,
  border: "1px solid var(--border)",
  background: "var(--bg-elevated)",
};

export const s = {
  card,
  cardChecked: { ...card, border: "1px solid var(--accent)" },
  content: { display: "flex", alignItems: "flex-start", gap: 12, flex: 1, minWidth: 0 },
  iconBox: {
    display: "grid",
    placeItems: "center",
    width: 32,
    height: 32,
    flexShrink: 0,
    borderRadius: 8,
    border: "1px solid var(--border)",
    color: "var(--text-muted)",
  },
  text: { display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 },
  nameRow: { display: "flex", alignItems: "center", gap: 8 },
  name: { fontSize: 14, fontWeight: 600, color: "var(--text-primary)" },
  disabled: {
    padding: "0 6px",
    fontSize: 11,
    color: "var(--text-muted)",
    border: "1px solid var(--border)",
    borderRadius: 4,
  },
  description: { fontSize: 13, lineHeight: 1.5, color: "var(--text-muted)" },
  estimate: { flexShrink: 0, fontSize: 12, color: "var(--text-muted)" },
} satisfies Record<string, CSSProperties>;
