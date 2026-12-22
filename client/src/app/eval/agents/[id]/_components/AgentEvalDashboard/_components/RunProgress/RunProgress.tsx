"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ProgressBar } from "@devdigest/ui";
import { progressPercent } from "@/lib/eval-format";
import { s } from "./styles";

/** Finished executions of the running set run, as text and as an accessible progress bar. */
export function RunProgress({ done, total }: { done: number; total: number }) {
  const t = useTranslations("eval");
  return (
    <div
      style={s.root}
      role="progressbar"
      aria-label={t("evalsTab.progressLabel", { done, total })}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
    >
      <span className="tnum" style={s.text}>
        {t("common.progress", { done, total })}
      </span>
      <div style={s.bar}>
        <ProgressBar value={progressPercent(done, total)} />
      </div>
    </div>
  );
}
