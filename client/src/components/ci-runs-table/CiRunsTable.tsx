/* CiRunsTable — the stored CI runs, one row each. Shared by /ci-runs and the
   agent's CI tab, which hides the columns it already answers. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import { formatRunTime } from "@/lib/eval-format";
import { isGithubUrl } from "@/lib/github-urls";
import { formatUsd } from "@/lib/format";
import { SEVERITIES, STATUS_TONES } from "./constants";
import { splitDuration } from "./helpers";
import { s } from "./styles";

interface Columns {
  showAgent: boolean;
  showRepo: boolean;
}

function Row({ run, showAgent, showRepo }: { run: CiRun } & Columns) {
  const t = useTranslations("ci");
  const none = t("runs.none");
  const jobHref = isGithubUrl(run.github_url) ? run.github_url : null;
  const hasFindings = SEVERITIES.some(({ key }) => run[key] != null);

  let duration = none;
  if (run.duration_s != null) {
    const { minutes, seconds } = splitDuration(run.duration_s);
    duration = minutes > 0 ? t("runs.minutes", { minutes, seconds }) : t("runs.seconds", { value: seconds });
  }

  let pullRequest: React.ReactNode = none;
  if (run.pr_number != null) {
    const label = t("runs.prNumber", { number: String(run.pr_number) });
    pullRequest = run.repo_id ? (
      <Link href={`/repos/${run.repo_id}/pulls/${run.pr_number}`} style={s.link}>
        {label}
      </Link>
    ) : (
      label
    );
  }

  return (
    <tr style={s.row}>
      <td style={s.td} className="tnum">
        {run.ran_at ? formatRunTime(run.ran_at) : none}
      </td>
      {showRepo && (
        <td style={s.td} className="mono">
          {run.repo}
        </td>
      )}
      <td style={s.td} className="tnum">
        {pullRequest}
      </td>
      <td style={s.td} className="mono">
        {run.head_sha ? run.head_sha.slice(0, 7) : none}
      </td>
      {showAgent && <td style={s.td}>{run.agent}</td>}
      <td style={s.statusCell}>
        <span style={{ ...s.status, ...STATUS_TONES[run.status] }}>{t(`status.${run.status}`)}</span>
        {run.status === "failed" && run.failure_reason && <span style={s.reason}>{run.failure_reason}</span>}
      </td>
      <td style={s.td}>{run.verdict ? t(`verdict.${run.verdict}`) : none}</td>
      <td style={s.td} className="tnum">
        {hasFindings ? (
          <span style={s.findings}>
            {SEVERITIES.map(({ key, color }) => {
              const count = run[key];
              return count == null ? null : (
                <span key={key} style={count > 0 ? { color } : undefined}>
                  {t(`severity.${key}`, { count })}
                </span>
              );
            })}
          </span>
        ) : (
          none
        )}
      </td>
      <td style={s.td} className="tnum">
        {formatUsd(run.cost_usd)}
      </td>
      <td style={s.td} className="tnum">
        {duration}
      </td>
      <td style={s.td}>
        {jobHref ? (
          <a
            href={jobHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("runs.viewLabel", { agent: run.agent, repo: run.repo })}
            style={s.link}
          >
            {t("runs.view")}
          </a>
        ) : (
          none
        )}
      </td>
    </tr>
  );
}

export function CiRunsTable({ runs, showAgent = true, showRepo = true }: { runs: CiRun[] } & Partial<Columns>) {
  const t = useTranslations("ci");
  const columns = [
    "time",
    ...(showRepo ? (["repo"] as const) : []),
    "pullRequest",
    "commit",
    ...(showAgent ? (["agent"] as const) : []),
    "status",
    "verdict",
    "findings",
    "cost",
    "duration",
    "job",
  ] as const;

  return (
    <div style={s.wrap}>
      <table style={s.table} aria-label={t("runs.table.label")}>
        <thead>
          <tr>
            {columns.map((key) => (
              <th key={key} scope="col" style={s.th}>
                {t(`runs.table.${key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <Row key={run.id} run={run} showAgent={showAgent} showRepo={showRepo} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
