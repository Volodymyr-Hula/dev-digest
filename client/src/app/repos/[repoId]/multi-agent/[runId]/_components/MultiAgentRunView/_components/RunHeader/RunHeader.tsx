/* RunHeader — Configure run link, view switch, the PR and the run totals. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { formatEstimate } from "@/lib/run-estimates";
import { configureHref } from "@/app/repos/[repoId]/multi-agent/[runId]/helpers";
import { s } from "./styles";

const VIEWS = ["columns", "tabs"] as const;

export function RunHeader({
  run,
  repoId,
  view,
  onViewChange,
}: {
  run: MultiAgentRun;
  repoId: string;
  view: (typeof VIEWS)[number];
  onViewChange: (view: (typeof VIEWS)[number]) => void;
}) {
  const t = useTranslations("runs");
  const totals = formatEstimate(run.total_duration_ms, run.total_cost_usd);

  return (
    <header style={s.header}>
      <div style={s.row}>
        <Link href={configureHref(repoId, run.pr_number)} style={s.configure}>
          <Icon.Settings size={14} />
          {t("results.configureRun")}
        </Link>
        <h1 style={s.title}>{t("results.title")}</h1>
        <span style={s.muted}>{t("results.selected", { count: run.agent_count })}</span>
        <div role="group" aria-label={t("results.view.label")} style={s.switch}>
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              style={s.switchButton(view === v)}
              onClick={() => onViewChange(v)}
            >
              {t(`results.view.${v}`)}
            </button>
          ))}
        </div>
      </div>
      <div style={s.row}>
        <span className="mono" style={s.muted}>
          {t("results.prNumber", { number: run.pr_number })}
        </span>
        <span style={s.prTitle} title={run.pr_title}>
          {run.pr_title}
        </span>
        <span className="tnum" style={s.meta}>
          {t("results.meta", {
            count: run.agent_count,
            duration: totals.duration,
            cost: totals.cost,
          })}
        </span>
      </div>
    </header>
  );
}
