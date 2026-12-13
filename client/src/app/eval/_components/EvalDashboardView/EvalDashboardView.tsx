/* /eval — Eval Dashboard: the latest eval run of every agent, the recent runs of all agents and
   "Run all agents". Polls through useEvalDashboard, so a run started elsewhere shows up. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RunEvalsDialog } from "@/components/run-evals-dialog";
import { useEvalDashboard, useStartEvalRuns, type StartEvalRunsResult } from "@/lib/hooks/evals";
import { AgentEvalTable } from "../AgentEvalTable";
import { RecentRuns } from "../RecentRuns";
import { eligibleAgents } from "./helpers";
import { s } from "./styles";

const HINT_ID = "eval-run-all-hint";

type DialogAgent = { agentId: string; name: string; activeCases: number };

export function EvalDashboardView() {
  const t = useTranslations("eval");
  const tAgents = useTranslations("agents");
  const { data, isLoading, isError, refetch } = useEvalDashboard();
  const start = useStartEvalRuns();
  // The agents the dialog was opened for: a poll must not change what the user confirms.
  const [dialogAgents, setDialogAgents] = React.useState<DialogAgent[] | null>(null);
  const [failures, setFailures] = React.useState<StartEvalRunsResult[]>([]);

  const agents = data?.agents ?? [];
  const eligible = eligibleAgents(agents);
  const canRunAll = !!data && eligible.length > 0;

  const confirm = (trials: number) => {
    if (!dialogAgents) return;
    setFailures([]);
    start.mutate(
      { agents: dialogAgents.map((a) => ({ agentId: a.agentId, name: a.name })), trials },
      {
        onSuccess: (results) => setFailures(results.filter((r) => r.error !== null)),
        onSettled: () => setDialogAgents(null),
      },
    );
  };

  return (
    <AppShell crumb={[{ label: tAgents("list.breadcrumbLab") }, { label: t("dashboard.title") }]}>
      {dialogAgents && (
        <RunEvalsDialog
          allAgents
          agents={dialogAgents}
          pending={start.isPending}
          onConfirm={confirm}
          onClose={() => setDialogAgents(null)}
        />
      )}
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("dashboard.title")}</h1>
            <p style={s.subtitle}>{t("dashboard.subtitle")}</p>
          </div>
          <div style={s.runAll}>
            <Button
              kind="primary"
              size="sm"
              icon="Play"
              disabled={!canRunAll}
              aria-describedby={data && !canRunAll ? HINT_ID : undefined}
              onClick={() =>
                setDialogAgents(eligible.map((a) => ({ agentId: a.agent_id, name: a.name, activeCases: a.active_cases })))
              }
            >
              {t("dashboard.runAll")}
            </Button>
            {data && !canRunAll && (
              <span id={HINT_ID} style={s.hint}>
                {t("dashboard.noEligibleAgents")}
              </span>
            )}
          </div>
        </div>

        {failures.length > 0 && (
          <div role="alert" style={s.failures}>
            <span style={s.failuresTitle}>{t("dashboard.startFailedTitle")}</span>
            <ul style={s.failuresList}>
              {failures.map((f) => (
                <li key={f.agentId}>{t("dashboard.startFailed", { agent: f.name, reason: f.error ?? "" })}</li>
              ))}
            </ul>
          </div>
        )}

        {isLoading && (
          <div style={s.skeletons}>
            <Skeleton height={56} />
            <Skeleton height={56} />
            <Skeleton height={56} />
          </div>
        )}
        {/* A failed background poll keeps the data already shown. */}
        {isError && !data && (
          <ErrorState body={t("dashboard.loadError")} retryLabel={t("common.retry")} onRetry={() => refetch()} />
        )}
        {data && (
          <>
            <section style={s.section}>
              <SectionLabel icon="Cpu">{t("dashboard.agentsHeading")}</SectionLabel>
              {agents.length === 0 ? (
                <EmptyState icon="Cpu" title={t("dashboard.noAgents")} />
              ) : (
                <AgentEvalTable agents={agents} />
              )}
            </section>
            <section style={s.section}>
              <SectionLabel icon="History">{t("dashboard.recentRuns")}</SectionLabel>
              <RecentRuns runs={data.recent_runs} />
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
