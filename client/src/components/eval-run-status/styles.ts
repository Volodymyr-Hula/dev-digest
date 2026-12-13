import type { IconName } from "@devdigest/ui";

type Tone = { color: string; bg: string; icon: IconName };

/** Colour is never the only signal: every status also has an icon and a text label. */
export const TONES: Record<"running" | "completed" | "partial" | "failed" | "cancelled", Tone> = {
  running: { color: "var(--accent)", bg: "var(--bg-hover)", icon: "RefreshCw" },
  completed: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
  partial: { color: "var(--warn)", bg: "var(--warn-bg)", icon: "AlertTriangle" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  cancelled: { color: "var(--text-muted)", bg: "var(--bg-hover)", icon: "Slash" },
};
