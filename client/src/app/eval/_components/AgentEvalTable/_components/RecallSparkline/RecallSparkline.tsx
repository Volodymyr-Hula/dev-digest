"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { NO_DATA } from "@/lib/format";
import { toPoints } from "./helpers";
import { HEIGHT, WIDTH } from "./constants";
import { s } from "./styles";

/**
 * Recall of the last runs as a small line on a fixed 0..1 scale (the vendor Sparkline fits its own
 * min..max and divides by zero for one point, so it would hide the real level of a flat series).
 */
export function RecallSparkline({ series }: { series: number[] }) {
  const t = useTranslations("eval");
  if (series.length === 0) return <span style={s.empty}>{NO_DATA}</span>;
  const pts = toPoints(series);
  const last = pts[pts.length - 1]!;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return (
    <svg
      role="img"
      aria-label={t("dashboard.sparklineLabel", { count: series.length })}
      width={WIDTH}
      height={HEIGHT}
      style={s.svg}
    >
      {pts.length > 1 && (
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      )}
      <circle cx={last.x} cy={last.y} r={2} fill="var(--accent)" />
    </svg>
  );
}
