/* RunSummary — model, prompt version, dataset version, trials and full-run cost of both runs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunRecord } from "@devdigest/shared";
import { formatUsd } from "@/lib/format";
import { formatRunTime } from "@/lib/eval-format";
import { s } from "./styles";

export function RunSummary({ base, target }: { base: EvalRunRecord; target: EvalRunRecord }) {
  const t = useTranslations("eval.compare");

  return (
    <div style={s.wrap}>
      <RunPanel heading={t("baseRun", { time: formatRunTime(base.ran_at) })} run={base} />
      <RunPanel heading={t("targetRun", { time: formatRunTime(target.ran_at) })} run={target} />
    </div>
  );
}

function RunPanel({ heading, run }: { heading: string; run: EvalRunRecord }) {
  const t = useTranslations("eval.compare");
  const tc = useTranslations("eval.common");

  return (
    <section aria-label={heading} style={s.panel}>
      <h3 style={s.heading}>{heading}</h3>
      <dl style={s.list}>
        <dt style={s.term}>{t("model")}</dt>
        <dd className="mono" style={s.value}>{run.model}</dd>
        <dt style={s.term}>{t("promptVersion")}</dt>
        <dd style={s.value}>{tc("promptVersionValue", { version: run.agent_version })}</dd>
        <dt style={s.term}>{t("datasetVersion")}</dt>
        <dd style={s.value}>{tc("datasetVersionValue", { version: run.dataset_version })}</dd>
        <dt style={s.term}>{t("trials")}</dt>
        <dd className="tnum" style={s.value}>{run.trials}</dd>
        <dt style={s.term}>{t("cost")}</dt>
        <dd className="tnum" style={s.value}>{formatUsd(run.cost_usd)}</dd>
      </dl>
    </section>
  );
}
