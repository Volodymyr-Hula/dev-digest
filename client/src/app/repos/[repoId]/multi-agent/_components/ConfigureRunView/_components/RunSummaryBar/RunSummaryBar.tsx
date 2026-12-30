/* RunSummaryBar — the run button and the estimated totals of the ticked agents. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { formatEstimate, type EstimateTotals } from "@/lib/run-estimates";
import { s } from "./styles";

export function RunSummaryBar({
  count,
  disabled,
  pending,
  totals,
  onRun,
}: {
  count: number;
  disabled: boolean;
  pending: boolean;
  /** Null when there is nothing to estimate (no PR or no tick). */
  totals: EstimateTotals | null;
  onRun: () => void;
}) {
  const t = useTranslations("runs");
  return (
    <div style={s.root}>
      <Button kind="primary" icon="Users" loading={pending} disabled={disabled} onClick={onRun}>
        {pending ? t("configure.running") : t("configure.run", { count })}
      </Button>
      {totals && (
        <div role="group" aria-label={t("configure.totalsLabel")} style={s.totals}>
          <span className="mono tnum">
            {t("configure.totals", formatEstimate(totals.durationMs, totals.costUsd))}
          </span>
          {totals.partial && <span style={s.partial}>{t("configure.partial")}</span>}
        </div>
      )}
    </div>
  );
}
