/* MetricsGrid — the three metrics over the common cases of both runs, plus the cost difference.
   A delta is signed text ("▲ +4 pt"); the arrow and the sign carry the direction, the colour only adds to it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalMetrics } from "@devdigest/shared";
import { NO_DATA, formatUsd } from "@/lib/format";
import { METRICS, formatDeltaPp, formatMetric } from "@/lib/eval-format";
import { DIRECTION_MARK, deltaDirection, formatCostDelta } from "@/app/eval/agents/[id]/_components/CompareModal/helpers";
import { s } from "./styles";

type Props = {
  base: EvalMetrics;
  target: EvalMetrics;
  deltas: EvalMetrics | null;
  baseCost: number | null;
  targetCost: number | null;
  costDelta: number | null;
};

export function MetricsGrid({ base, target, deltas, baseCost, targetCost, costDelta }: Props) {
  const t = useTranslations("eval.compare");
  const tc = useTranslations("eval.common");

  return (
    <ul aria-label={t("metrics")} style={s.grid}>
      {METRICS.map((metric) => {
        const delta = deltas?.[metric];
        const direction = deltaDirection(delta);
        return (
          <li key={metric} style={s.card}>
            <span style={s.label}>{tc(`metrics.${metric}`)}</span>
            <div style={s.values}>
              <span className="tnum" style={s.before}>{formatMetric(base[metric])}</span>
              <span aria-hidden="true">→</span>
              <span className="tnum" style={s.after}>{formatMetric(target[metric])}</span>
              <span className="tnum" style={s.delta(direction ?? "flat")}>
                {direction ? (
                  <>
                    <span aria-hidden="true">{DIRECTION_MARK[direction]} </span>
                    {formatDeltaPp(delta)}
                  </>
                ) : (
                  NO_DATA
                )}
              </span>
            </div>
          </li>
        );
      })}
      <li style={s.card}>
        <span style={s.label}>{t("costDelta")}</span>
        <div style={s.values}>
          <span className="tnum" style={s.before}>{formatUsd(baseCost)}</span>
          <span aria-hidden="true">→</span>
          <span className="tnum" style={s.after}>{formatUsd(targetCost)}</span>
          <span className="tnum" style={s.delta("neutral")}>{formatCostDelta(costDelta)}</span>
        </div>
      </li>
    </ul>
  );
}
