/* AgentColumnCard — one agent run: name, status, duration, cost, score, findings, View trace. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { CircularScore, Icon, SEV } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { SEV_COLOR } from "@/components/finding-card";
import { lineLabel, sortBySeverity } from "@/lib/findings";
import { formatEstimate } from "@/lib/run-estimates";
import { severityKey } from "@/app/repos/[repoId]/multi-agent/[runId]/helpers";
import { RunNote } from "@/app/repos/[repoId]/multi-agent/[runId]/_components/MultiAgentRunView/_components/RunNote";
import { s } from "./styles";

export function AgentColumnCard({
  column,
  onOpenFinding,
  onOpenTrace,
}: {
  column: AgentColumn;
  onOpenFinding: (findingId: string) => void;
  onOpenTrace: () => void;
}) {
  const t = useTranslations("runs");
  const { agent_name: agent, findings, score } = column;
  const done = column.status === "done";
  const status = t(`results.status.${column.status}`);
  const stats = formatEstimate(column.duration_ms, column.cost_usd);

  return (
    <section aria-label={t("column.ariaLabel", { agent, status })} style={s.card}>
      <div style={s.head}>
        <div style={s.headText}>
          <div style={s.name} title={agent}>
            {agent}
          </div>
          <div className="tnum" style={s.stats}>
            <span style={s.status(column.status === "failed")}>{status}</span>
            <span title={t("column.duration")}>{stats.duration}</span>
            <span title={t("column.cost")}>{stats.cost}</span>
          </div>
        </div>
        {score != null && (
          <div role="img" aria-label={t("column.score", { score })}>
            <CircularScore score={score} size={36} stroke={3} />
          </div>
        )}
      </div>

      <div style={s.body}>
        {!done && <RunNote column={column} />}
        {done && findings.length === 0 && <p style={s.empty}>{t("column.noFindings")}</p>}
        {done &&
          sortBySeverity(findings).map((f) => {
            const severity = t(severityKey(f.severity));
            const location = `${f.file}:${lineLabel(f)}`;
            const SevIcon = Icon[SEV[f.severity].icon];
            return (
              <button
                key={f.id}
                type="button"
                style={s.finding(SEV_COLOR[f.severity]!)}
                aria-label={t("column.openFinding", { severity, title: f.title })}
                onClick={() => onOpenFinding(f.id)}
              >
                <span style={s.severity(SEV_COLOR[f.severity]!)}>
                  <SevIcon size={12} />
                  {severity}
                </span>
                <span style={s.title} title={f.title}>
                  {f.title}
                </span>
                <span className="mono" style={s.location} title={location}>
                  {location}
                </span>
              </button>
            );
          })}
      </div>

      <div style={s.foot}>
        <button
          type="button"
          style={s.trace}
          aria-label={t("column.viewTraceAria", { agent })}
          onClick={onOpenTrace}
        >
          {t("viewTrace")}
        </button>
        {done && <span>{t("column.findingsCount", { count: findings.length })}</span>}
      </div>
    </section>
  );
}
