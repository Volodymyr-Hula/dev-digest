/* BlastSummary — the counts row: N symbols · N callers · N endpoints · N crons. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { s } from "./styles";

export interface BlastSummaryCounts {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

const STATS = ["symbols", "callers", "endpoints", "crons"] as const;

export function BlastSummary({ counts }: { counts: BlastSummaryCounts }) {
  const t = useTranslations("blast");
  return (
    <ul data-testid="blast-summary" style={s.row}>
      {STATS.map((key) => (
        <li key={key} data-testid={`blast-stat-${key}`}>
          <span className="tnum" style={s.value}>
            {counts[key]}
          </span>
          {t(`stat.${key}`)}
        </li>
      ))}
    </ul>
  );
}
