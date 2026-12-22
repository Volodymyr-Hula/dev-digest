/* MetricTrendChart — recall, precision and citation accuracy per run as a hand-written SVG.
   The y axis is exactly 0..1. A null value is a gap in that metric's line only; a line is broken
   between runs of different case sets and the break is labelled. Each run is a focusable band:
   hover or keyboard focus shows its details. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { EvalMetricName, EvalTrendPoint } from "@devdigest/shared";
import { METRICS, formatMetric, formatRunTime } from "@/lib/eval-format";
import { formatRunDay } from "@/app/eval/agents/[id]/helpers";
import { TrendLegend } from "./_components/TrendLegend";
import { TrendTooltip } from "./_components/TrendTooltip";
import { BOTTOM_PAD, MARKER_RADIUS, SERIES, VIEW_WIDTH, Y_TICKS } from "./constants";
import {
  bandOf,
  buildSegments,
  caseSetChanges,
  clampLabelX,
  estimateTextWidth,
  layoutLabels,
  makePlot,
  pickTimeLabelIndices,
  segmentPath,
  sortChronological,
  xAt,
  yAt,
} from "./helpers";
import { s } from "./styles";

/** Completed run: filled circle. Partial run: hollow diamond. */
function Marker({ x, y, color, partial }: { x: number; y: number; color: string; partial: boolean }) {
  if (partial) {
    const r = MARKER_RADIUS + 1.5;
    return (
      <polygon
        points={`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`}
        fill="var(--bg-elevated)"
        stroke={color}
        strokeWidth={2}
        data-marker="partial"
      />
    );
  }
  return <circle cx={x} cy={y} r={MARKER_RADIUS} fill={color} data-marker="completed" />;
}

export function MetricTrendChart({ trend }: { trend: EvalTrendPoint[] }) {
  const t = useTranslations("eval");
  const tipId = React.useId();
  const points = React.useMemo(() => sortChronological(trend), [trend]);
  const count = points.length;
  const [active, setActive] = React.useState<number | null>(null);

  const changes = caseSetChanges(points);
  const columns = makePlot(0); // left and right do not depend on the label rows
  const xs = (i: number) => xAt(i, count, columns);
  const labels = layoutLabels(
    changes.map((c) => ({
      center: (xs(c.index - 1) + xs(c.index)) / 2,
      text: t("agentDashboard.trend.caseSetChanged", { from: c.from, to: c.to }),
    })),
  );
  const rows = labels.reduce((max, l) => Math.max(max, l.row + 1), 0);
  const plot = makePlot(rows);
  const height = plot.bottom + BOTTOM_PAD;
  const activePoint = active !== null ? points[active] : undefined;

  const showAt = (i: number) => () => setActive(i);
  const hide = () => setActive(null);

  const runLabel = (p: EvalTrendPoint) => {
    const values = METRICS.filter((m) => p[m] != null).map((m) =>
      t("agentDashboard.trend.pointLabel", {
        metric: t(`common.metrics.${m}`),
        value: formatMetric(p[m]),
        time: formatRunTime(p.ran_at),
      }),
    );
    return values.length
      ? values.join("; ")
      : `${t("agentDashboard.trend.tooltip.time")}: ${formatRunTime(p.ran_at)}`;
  };

  const timeIdx = pickTimeLabelIndices(count);

  return (
    <section style={s.card} aria-label={t("agentDashboard.trend.title")}>
      <div style={s.header}>
        <div style={s.title}>
          <SectionLabel icon="TrendingUp">{t("agentDashboard.trend.title")}</SectionLabel>
        </div>
        <TrendLegend />
      </div>
      <div style={s.scroller}>
        <div style={s.frame}>
          <svg
            viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
            style={s.svg}
            role="group"
            aria-label={t("agentDashboard.trend.chartLabel")}
          >
            {/* y axis: exactly 0..1 */}
            {Y_TICKS.map((tick) => {
              const y = yAt(tick, plot);
              const edge = tick === 0 || tick === 1;
              return (
                <g key={tick} data-testid="y-tick">
                  <line
                    x1={plot.left}
                    x2={plot.right}
                    y1={y}
                    y2={y}
                    stroke={edge ? "var(--border-strong)" : "var(--border)"}
                    strokeWidth={1}
                  />
                  <text x={plot.left - 8} y={y + 4} textAnchor="end" className="mono tnum" style={s.axisText}>
                    {String(tick)}
                  </text>
                </g>
              );
            })}

            {/* case set changes */}
            {changes.map((c, n) => {
              const x = (xs(c.index - 1) + xs(c.index)) / 2;
              const label = labels[n]!;
              return (
                <g key={c.index} data-testid="case-set-break">
                  <line
                    x1={x}
                    x2={x}
                    y1={plot.top - 4}
                    y2={plot.bottom}
                    stroke="var(--text-muted)"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  <text x={label.x} y={plot.top - 8 - (rows - 1 - label.row) * 16} style={s.breakText}>
                    {t("agentDashboard.trend.caseSetChanged", { from: c.from, to: c.to })}
                  </text>
                </g>
              );
            })}

            {/* one focusable band per run: hover and keyboard reach every run */}
            {points.map((p, i) => {
              const band = bandOf(i, count, plot);
              return (
                <rect
                  key={p.run_id}
                  x={band.x}
                  y={plot.top}
                  width={band.width}
                  height={plot.bottom - plot.top}
                  tabIndex={0}
                  role="img"
                  aria-label={runLabel(p)}
                  aria-describedby={active === i ? tipId : undefined}
                  style={s.band(active === i)}
                  onMouseEnter={showAt(i)}
                  onMouseLeave={hide}
                  onFocus={showAt(i)}
                  onBlur={hide}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") hide();
                  }}
                  data-run-id={p.run_id}
                />
              );
            })}

            {/* series */}
            {METRICS.map((m: EvalMetricName) => {
              const segments = buildSegments(points, m);
              const valued = segments.reduce((n, seg) => n + seg.length, 0);
              const { color, dash } = SERIES[m];
              return (
                <g
                  key={m}
                  role="img"
                  aria-label={t("agentDashboard.trend.seriesLabel", { metric: t(`common.metrics.${m}`), count: valued })}
                  data-series={m}
                  style={{ pointerEvents: "none" }}
                >
                  {segments.map((seg) => {
                    const d = segmentPath(seg, points, m, plot);
                    return d ? (
                      <path
                        key={seg[0]}
                        d={d}
                        fill="none"
                        stroke={color}
                        strokeWidth={2.5}
                        strokeDasharray={dash}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : null;
                  })}
                  {points.map((p, i) =>
                    p[m] == null ? null : (
                      <Marker
                        key={p.run_id}
                        x={xAt(i, count, plot)}
                        y={yAt(p[m] ?? 0, plot)}
                        color={color}
                        partial={p.status === "partial"}
                      />
                    ),
                  )}
                </g>
              );
            })}

            {/* time axis */}
            {timeIdx.map((i) => {
              const text = formatRunDay(points[i]!.ran_at);
              const width = estimateTextWidth(text);
              return (
                <text
                  key={points[i]!.run_id}
                  x={clampLabelX(xAt(i, count, plot), width, VIEW_WIDTH)}
                  y={plot.bottom + 20}
                  className="tnum"
                  style={s.axisText}
                >
                  {text}
                </text>
              );
            })}

            {count === 0 && (
              <text
                x={(plot.left + plot.right) / 2}
                y={(plot.top + plot.bottom) / 2}
                textAnchor="middle"
                style={s.emptyText}
              >
                {t("agentDashboard.trend.empty")}
              </text>
            )}
          </svg>
          {activePoint && active !== null && (
            <TrendTooltip
              id={tipId}
              point={activePoint}
              leftPct={(xAt(active, count, plot) / VIEW_WIDTH) * 100}
              side={xAt(active, count, plot) > VIEW_WIDTH / 2 ? "right" : "left"}
            />
          )}
        </div>
      </div>
      <p style={s.note}>{t("agentDashboard.trend.gapNote")}</p>
    </section>
  );
}
