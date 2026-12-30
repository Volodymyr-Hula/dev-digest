import type { CSSProperties } from "react";

/** Co-located styles for ConfigureRunView. */
export const s = {
  page: { maxWidth: 760, margin: "0 auto", padding: "32px 32px 44px" },
  title: { margin: 0, fontSize: 24, fontWeight: 700, color: "var(--text-primary)" },
  subtitle: { margin: "10px 0 0", fontSize: 14, lineHeight: 1.6, color: "var(--text-secondary)" },
  stepHead: { display: "flex", alignItems: "center", gap: 11, marginTop: 28 },
  stepNumber: {
    display: "grid",
    placeItems: "center",
    width: 24,
    height: 24,
    borderRadius: "50%",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    color: "var(--accent)",
    fontSize: 12,
    fontWeight: 700,
  },
  stepTitle: { margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text-primary)" },
  stepActions: { marginLeft: "auto", display: "flex", gap: 14 },
  textButton: {
    border: "none",
    background: "transparent",
    padding: 0,
    fontSize: 13,
    fontWeight: 600,
    color: "var(--accent)",
    cursor: "pointer",
  },
  stepBody: { marginTop: 12, paddingLeft: 35 },
  placeholder: {
    border: "1px dashed var(--border-strong)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
  },
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 },
  latest: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    marginTop: 16,
    fontSize: 13,
    fontWeight: 600,
    color: "var(--accent)",
  },
} satisfies Record<string, CSSProperties>;
