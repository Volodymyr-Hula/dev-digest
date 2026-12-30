/* AgentPanel — the selected agent's summary card and its findings with their actions. A failed
   action changes nothing on screen (no optimistic update); the global handler toasts it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { CircularScore, Markdown } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { sortBySeverity } from "@/lib/findings";
import { useFindingAction } from "@/lib/hooks/reviews";
import { formatEstimate } from "@/lib/run-estimates";
import { RunNote } from "@/app/repos/[repoId]/multi-agent/[runId]/_components/MultiAgentRunView/_components/RunNote";
import { s } from "./styles";

export function AgentPanel({
  column,
  findingId,
  focusSeq,
  prId,
  repoFullName,
  headSha,
  onOpenTrace,
}: {
  column: AgentColumn;
  /** The ?finding= id: that card opens expanded and is scrolled into view. */
  findingId: string | null;
  focusSeq: number;
  prId: string;
  repoFullName: string | null;
  headSha: string;
  onOpenTrace: () => void;
}) {
  const t = useTranslations("runs");
  const act = useFindingAction();
  const { agent_name: agent, findings, score } = column;
  const done = column.status === "done";
  const stats = formatEstimate(column.duration_ms, column.cost_usd);

  const target = React.useRef<HTMLDivElement>(null);
  const hasTarget = findings.some((f) => f.id === findingId);
  React.useEffect(() => {
    if (hasTarget) target.current?.scrollIntoView({ block: "center" });
  }, [hasTarget, findingId, focusSeq, column.run_id]);

  return (
    <div style={s.root}>
      <section aria-label={t("tabs.summaryLabel")} style={s.summary}>
        {score != null && (
          <div role="img" aria-label={t("column.score", { score })}>
            <CircularScore score={score} size={48} />
          </div>
        )}
        <div style={s.main}>
          <div style={s.head}>
            <span style={s.name} title={agent}>
              {agent}
            </span>
            <span style={s.status}>{t(`results.status.${column.status}`)}</span>
          </div>
          {done ? (
            <div style={s.prose}>
              <Markdown>{column.summary || t("tabs.noSummary")}</Markdown>
            </div>
          ) : (
            <RunNote column={column} />
          )}
        </div>
        <div style={s.side}>
          <button
            type="button"
            style={s.trace}
            aria-label={t("column.viewTraceAria", { agent })}
            onClick={onOpenTrace}
          >
            {t("viewTrace")}
          </button>
          <span className="tnum" title={t("column.duration")}>
            {stats.duration}
          </span>
          <span className="tnum" title={t("column.cost")}>
            {stats.cost}
          </span>
        </div>
      </section>

      {done && (
        <section aria-label={t("tabs.findingsLabel")} style={s.findings}>
          {findings.length === 0 && <p style={s.empty}>{t("column.noFindings")}</p>}
          {sortBySeverity(findings).map((f) => {
            const focused = f.id === findingId;
            return (
              <div key={f.id} ref={focused ? target : undefined}>
                <FindingCard
                  // A new key remounts the card, so it opens even if it was already listed.
                  key={focused ? `focused-${focusSeq}` : "listed"}
                  f={f}
                  focused={focused}
                  defaultExpanded={focused}
                  severityLabel
                  learn
                  repoFullName={repoFullName}
                  headSha={headSha}
                  pending={act.isPending && act.variables?.findingId === f.id}
                  onAction={(action) => act.mutate({ findingId: f.id, action, prId })}
                />
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
