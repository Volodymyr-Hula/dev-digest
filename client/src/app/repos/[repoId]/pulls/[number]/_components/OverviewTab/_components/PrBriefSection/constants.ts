import type { IconName } from "@devdigest/ui";
import type { RiskSeverity } from "@devdigest/shared";

/** Icon per known risk `kind`; any other value gets `RISK_KIND_FALLBACK_ICON`. */
export const RISK_KIND_ICON: Record<string, IconName> = {
  security: "Shield",
  auth: "Lock",
  dependency: "Boxes",
  performance: "Gauge",
  data: "Database",
  api: "Globe",
};

export const RISK_KIND_FALLBACK_ICON: IconName = "AlertTriangle";

/** Severity badge colours (CSS variables); the label comes from `brief.severity.<level>`. */
export const SEVERITY_COLORS: Record<RiskSeverity, { color: string; bg: string }> = {
  high: { color: "var(--crit)", bg: "var(--crit-bg)" },
  medium: { color: "var(--warn)", bg: "var(--warn-bg)" },
  low: { color: "var(--info)", bg: "var(--info-bg)" },
};
