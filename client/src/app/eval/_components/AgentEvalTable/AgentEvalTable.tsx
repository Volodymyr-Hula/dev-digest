"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { EvalAgentRow } from "@devdigest/shared";
import { METRICS, formatMetric, formatRunTime } from "@/lib/eval-format";
import { isLinkClick } from "@/app/eval/helpers";
import { RecallSparkline } from "./_components/RecallSparkline";
import { METRIC_COLORS } from "./constants";
import { s } from "./styles";

const METRIC_COLUMN_KEYS = { recall: "recall", precision: "precision", citation_accuracy: "citation" } as const;

function Row({ agent }: { agent: EvalAgentRow }) {
  const t = useTranslations("eval");
  const router = useRouter();
  const href = `/eval/agents/${agent.agent_id}`;
  const run = agent.latest;
  return (
    <tr
      style={s.row}
      onClick={(e) => {
        if (!isLinkClick(e.target)) router.push(href);
      }}
    >
      <td style={s.td}>
        <div style={s.nameCell}>
          <Link href={href} aria-label={t("dashboard.openAgent", { name: agent.name })} style={s.link}>
            {agent.name}
          </Link>
          {!agent.enabled && <Badge>{t("dashboard.disabledAgent")}</Badge>}
          {agent.running && (
            <Badge color="var(--accent)" icon="RefreshCw">
              {t("dashboard.running")}
            </Badge>
          )}
        </div>
      </td>
      <td style={s.td} className="mono">
        {agent.model}
      </td>
      {run ? (
        <>
          <td style={s.td} className="tnum">
            {t("common.promptVersionValue", { version: run.agent_version })}
          </td>
          <td style={s.td} className="tnum">
            {formatRunTime(run.ran_at)}
          </td>
          <td style={s.td} className="tnum">
            {run.cases_passed}/{run.cases_total}
          </td>
          {METRICS.map((m) => (
            <td key={m} style={s.td} className="tnum">
              <span style={s.metric(METRIC_COLORS[m])}>{formatMetric(run[m])}</span>
            </td>
          ))}
          <td style={s.td}>
            <RecallSparkline series={agent.recall_series} />
          </td>
        </>
      ) : (
        <td style={{ ...s.td, ...s.muted }} colSpan={7}>
          {t("dashboard.noRuns")}
        </td>
      )}
    </tr>
  );
}

/** One row per agent with its latest run's scores; a click on the row or the name opens the agent's eval page. */
export function AgentEvalTable({ agents }: { agents: EvalAgentRow[] }) {
  const t = useTranslations("eval");
  return (
    <div style={s.wrap}>
      <table style={s.table}>
        <thead>
          <tr>
            <th scope="col" style={s.th}>
              {t("dashboard.columns.agent")}
            </th>
            <th scope="col" style={s.th}>
              {t("dashboard.columns.model")}
            </th>
            <th scope="col" style={s.th}>
              {t("dashboard.columns.promptVersion")}
            </th>
            <th scope="col" style={s.th}>
              {t("dashboard.columns.time")}
            </th>
            <th scope="col" style={s.th}>
              {t("dashboard.columns.cases")}
            </th>
            {METRICS.map((m) => (
              <th key={m} scope="col" style={s.th}>
                {t(`dashboard.columns.${METRIC_COLUMN_KEYS[m]}`)}
              </th>
            ))}
            <th scope="col" style={s.th}>
              {t("dashboard.columns.trend")}
            </th>
          </tr>
        </thead>
        <tbody>
          {agents.map((a) => (
            <Row key={a.agent_id} agent={a} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
