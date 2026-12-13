"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { EvalMetrics, EvalRunRecord } from "@devdigest/shared";
import { METRICS, formatDeltaPp, formatMetric } from "@/lib/eval-format";
import { NO_DATA } from "@/lib/format";
import { DELTA_DOWN, DELTA_FLAT, DELTA_UP } from "./constants";
import { s } from "./styles";

function Card({ label, value, delta, deltaTitle }: { label: string; value: string; delta?: number | null; deltaTitle?: string }) {
  const text = formatDeltaPp(delta);
  const tone = !delta ? DELTA_FLAT : delta > 0 ? DELTA_UP : DELTA_DOWN;
  const DeltaIcon = Icon[tone.icon];
  return (
    <div style={s.card}>
      <span style={s.label}>{label}</span>
      <span className="tnum" style={s.value}>
        {value}
      </span>
      {text && (
        // Direction is carried by the sign in the text and by the arrow icon, not by colour alone.
        <span style={s.delta(tone.color)} title={deltaTitle}>
          <DeltaIcon size={13} aria-hidden="true" />
          {text}
        </span>
      )}
    </div>
  );
}

/**
 * Metric cards of one eval run. A metric without a value shows "—"; a delta (percentage points
 * against the previous run of the same case set) is shown only when `deltas` carries one.
 */
export function EvalMetricCards({ run, deltas }: { run: EvalRunRecord | null; deltas?: EvalMetrics | null }) {
  const t = useTranslations("eval");
  return (
    <section aria-label={t("metricCards.ariaLabel")} style={s.root}>
      <div style={s.caption}>
        {run ? t("metricCards.latestRun", { time: new Date(run.ran_at).toLocaleString() }) : t("metricCards.noRun")}
      </div>
      <div style={s.grid}>
        {METRICS.map((m) => (
          <Card
            key={m}
            label={t(`common.metrics.${m}`)}
            value={run ? formatMetric(run[m]) : NO_DATA}
            delta={run ? deltas?.[m] : null}
            deltaTitle={t("metricCards.deltaVsPrevious", { delta: formatDeltaPp(deltas?.[m]) ?? "" })}
          />
        ))}
        <Card label={t("metricCards.invalidCitations")} value={run ? String(run.invalid_citations) : NO_DATA} />
        <Card label={t("metricCards.unlabelled")} value={run ? String(run.unlabelled) : NO_DATA} />
        <Card
          label={t("metricCards.casesPassed")}
          value={run ? `${run.cases_passed}/${run.cases_total}` : NO_DATA}
        />
      </div>
      {run?.status === "partial" && (
        <div style={s.note}>
          <Icon.AlertTriangle size={14} aria-hidden="true" />
          {t("metricCards.partialNote", { count: run.cases_errored })}
        </div>
      )}
    </section>
  );
}
