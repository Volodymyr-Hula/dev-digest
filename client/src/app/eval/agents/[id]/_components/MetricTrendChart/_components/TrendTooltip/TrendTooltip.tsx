"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalTrendPoint } from "@devdigest/shared";
import { METRICS, formatMetric, formatRunTime } from "@/lib/eval-format";
import { formatUsd } from "@/lib/format";
import { s } from "./styles";

/** Details of one run, shown while its band is hovered or focused. Plain text only. */
export function TrendTooltip({
  id,
  point,
  leftPct,
  side,
}: {
  id: string;
  point: EvalTrendPoint;
  leftPct: number;
  side: "left" | "right";
}) {
  const t = useTranslations("eval");
  const rows: [string, string][] = [
    [t("agentDashboard.trend.tooltip.status"), t(`status.${point.status}`)],
    [t("agentDashboard.trend.tooltip.model"), point.model],
    [t("agentDashboard.trend.tooltip.promptVersion"), t("common.promptVersionValue", { version: point.agent_version })],
    [t("agentDashboard.trend.tooltip.datasetVersion"), t("common.datasetVersionValue", { version: point.dataset_version })],
    [t("agentDashboard.trend.tooltip.cost"), formatUsd(point.cost_usd)],
    [t("agentDashboard.trend.tooltip.trials"), String(point.trials)],
    ...METRICS.map((m): [string, string] => [t(`common.metrics.${m}`), formatMetric(point[m])]),
  ];
  return (
    <div role="tooltip" id={id} style={s.root(leftPct, side)}>
      <div style={s.time}>
        {t("agentDashboard.trend.tooltip.time")}: {formatRunTime(point.ran_at)}
      </div>
      <dl style={s.list}>
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt style={s.term}>{label}</dt>
            <dd className="tnum" style={s.value}>
              {value}
            </dd>
          </React.Fragment>
        ))}
      </dl>
    </div>
  );
}
