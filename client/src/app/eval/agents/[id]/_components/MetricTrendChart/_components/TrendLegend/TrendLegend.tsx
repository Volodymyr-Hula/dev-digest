"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { METRICS } from "@/lib/eval-format";
import { MARKER_RADIUS, SERIES } from "@/app/eval/agents/[id]/_components/MetricTrendChart/constants";
import { s } from "./styles";

/** Series by line style and name, run kinds by marker shape: colour is never the only cue. */
export function TrendLegend() {
  const t = useTranslations("eval");
  return (
    <ul style={{ ...s.root, listStyle: "none", margin: 0, padding: 0 }} aria-label={t("agentDashboard.trend.chartLabel")}>
      {METRICS.map((m) => (
        <li key={m} style={s.item}>
          <svg width={30} height={10} aria-hidden="true">
            <line
              x1={1}
              y1={5}
              x2={29}
              y2={5}
              stroke={SERIES[m].color}
              strokeWidth={2.5}
              strokeDasharray={SERIES[m].dash}
              strokeLinecap="round"
            />
          </svg>
          {t(`common.metrics.${m}`)}
        </li>
      ))}
      <li aria-hidden="true" style={s.divider} />
      <li style={s.item}>
        <svg width={12} height={12} aria-hidden="true">
          <circle cx={6} cy={6} r={MARKER_RADIUS} fill="var(--text-secondary)" />
        </svg>
        {t("agentDashboard.trend.completedMarker")}
      </li>
      <li style={s.item}>
        <svg width={12} height={12} aria-hidden="true">
          <polygon points="6,0.5 11.5,6 6,11.5 0.5,6" fill="var(--bg-elevated)" stroke="var(--text-secondary)" strokeWidth={1.5} />
        </svg>
        {t("agentDashboard.trend.partialMarker")}
      </li>
    </ul>
  );
}
