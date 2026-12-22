"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { EvalRunRecord } from "@devdigest/shared";
import { EvalRunStatusBadge } from "@/components/eval-run-status";
import { METRICS, formatMetric, formatRunTime } from "@/lib/eval-format";
import { isLinkClick } from "@/app/eval/helpers";
import { s } from "./styles";

const METRIC_COLUMN_KEYS = { recall: "recall", precision: "precision", citation_accuracy: "citation" } as const;

function Row({ run }: { run: EvalRunRecord }) {
  const t = useTranslations("eval");
  const router = useRouter();
  const href = `/eval/agents/${run.agent_id}?run=${encodeURIComponent(run.id)}`;
  return (
    <tr
      style={s.row}
      onClick={(e) => {
        if (!isLinkClick(e.target)) router.push(href);
      }}
    >
      <td style={s.td}>
        <Link href={href} style={s.link}>
          {run.agent_name}
        </Link>
      </td>
      <td style={s.td} className="tnum">
        {formatRunTime(run.ran_at)}
      </td>
      <td style={s.td} className="tnum">
        {t("common.promptVersionValue", { version: run.agent_version })}
      </td>
      <td style={s.td} className="tnum">
        {t("common.datasetVersionValue", { version: run.dataset_version })}
      </td>
      <td style={s.td}>
        <EvalRunStatusBadge status={run.status} />
      </td>
      {METRICS.map((m) => (
        <td key={m} style={s.td} className="tnum">
          {formatMetric(run[m])}
        </td>
      ))}
      <td style={s.td} className="tnum">
        {run.cases_passed}/{run.cases_total}
      </td>
    </tr>
  );
}

/** The latest set runs of all agents; each row opens that run on the agent's eval page. */
export function RecentRuns({ runs }: { runs: EvalRunRecord[] }) {
  const t = useTranslations("eval");
  if (runs.length === 0) return <p style={s.empty}>{t("dashboard.noRecentRuns")}</p>;
  return (
    <div style={s.wrap}>
      <table style={s.table}>
        <thead>
          <tr>
            {(["agent", "time", "promptVersion", "datasetVersion", "status"] as const).map((k) => (
              <th key={k} scope="col" style={s.th}>
                {t(`dashboard.recentColumns.${k}`)}
              </th>
            ))}
            {METRICS.map((m) => (
              <th key={m} scope="col" style={s.th}>
                {t(`dashboard.recentColumns.${METRIC_COLUMN_KEYS[m]}`)}
              </th>
            ))}
            <th scope="col" style={s.th}>
              {t("dashboard.recentColumns.cases")}
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <Row key={r.id} run={r} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
