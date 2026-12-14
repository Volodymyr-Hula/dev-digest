/* EvalsTab — the agent's regression set: latest run metrics, "Run all evals" with live progress
   and the list of eval cases (add, edit, run one, delete). Polling comes from the dashboard hook. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Icon, ProgressBar, SectionLabel, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { CaseEditor } from "@/components/eval-case-editor";
import { EvalMetricCards } from "@/components/eval-metric-cards";
import { RunEvalsDialog } from "@/components/run-evals-dialog";
import { DEFAULT_EVAL_PERIOD, progressPercent } from "@/lib/eval-format";
import { useCancelEvalRun, useEvalAgentDashboard, useEvalCases, useStartEvalRun } from "@/lib/hooks/evals";
import { CaseRow } from "./_components/CaseRow";
import { agentDashboardHref } from "./constants";
import { s } from "./styles";
import { useRefetchOnRunProgress } from "@/lib/hooks/use-refetch-on-run-progress";

/** `null` = the editor is closed; `{ caseId: null }` = a new case. */
type EditorTarget = { caseId: string | null } | null;

export function EvalsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("eval");
  const cases = useEvalCases(agent.id);
  const dash = useEvalAgentDashboard(agent.id, DEFAULT_EVAL_PERIOD);
  const start = useStartEvalRun();
  const cancel = useCancelEvalRun();
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editor, setEditor] = React.useState<EditorTarget>(null);

  const running = dash.data?.running ?? null;
  const activeCases = dash.data?.active_cases ?? 0;
  const noActiveCases = !!dash.data && activeCases === 0;
  useRefetchOnRunProgress(running, cases.refetch);

  const runDisabled = !dash.data || activeCases === 0 || !!running;
  const confirmRun = (trials: number) =>
    start.mutate({ agentId: agent.id, trials }, { onSuccess: () => setDialogOpen(false) });

  return (
    <div style={s.wrap}>
      <section style={s.metrics}>
        <SectionLabel
          icon="Gauge"
          right={
            <Link href={agentDashboardHref(agent.id)} style={s.dashboardLink}>
              {t("evalsTab.viewFullDashboard")}
              <Icon.ArrowRight size={13} aria-hidden="true" />
            </Link>
          }
        >
          {t("evalsTab.metricsHeading")}
        </SectionLabel>
        {dash.isLoading && <Skeleton height={110} />}
        {dash.isError && !dash.data && (
          <ErrorState
            title={t("common.loadError")}
            retryLabel={t("common.retry")}
            onRetry={() => dash.refetch()}
          />
        )}
        {dash.data && <EvalMetricCards run={dash.data.latest} deltas={dash.data.deltas_pp} />}
      </section>

      <section>
        <div style={s.casesHeader}>
          <h2 style={s.h2}>{t("evalsTab.heading")}</h2>
          <div style={s.actions}>
            {running && (
              <Button
                kind="secondary"
                icon="X"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate(running.id)}
              >
                {cancel.isPending ? t("evalsTab.cancelling") : t("evalsTab.cancelRun")}
              </Button>
            )}
            <Button
              kind="secondary"
              icon="Play"
              disabled={runDisabled}
              title={noActiveCases ? t("evalsTab.noActiveCases") : undefined}
              onClick={() => setDialogOpen(true)}
            >
              {t("evalsTab.runAll")}
            </Button>
            <Button kind="primary" icon="Plus" onClick={() => setEditor({ caseId: null })}>
              {t("evalsTab.newCase")}
            </Button>
          </div>
        </div>
        {noActiveCases && !running && <p style={s.hint}>{t("evalsTab.noActiveCases")}</p>}

        {running && (
          <div
            style={s.progress}
            role="progressbar"
            aria-label={t("evalsTab.progressLabel", { done: running.executions_done, total: running.executions_total })}
            aria-valuemin={0}
            aria-valuemax={running.executions_total}
            aria-valuenow={running.executions_done}
          >
            <span className="tnum" style={s.progressText}>
              {t("evalsTab.progress", { done: running.executions_done, total: running.executions_total })}
            </span>
            <div style={s.progressBar}>
              <ProgressBar value={progressPercent(running.executions_done, running.executions_total)} />
            </div>
          </div>
        )}

        {cases.isLoading && (
          <div style={s.list}>
            <Skeleton height={64} />
            <Skeleton height={64} />
            <Skeleton height={64} />
          </div>
        )}
        {cases.isError && !cases.data && (
          <ErrorState
            title={t("evalsTab.loadError")}
            retryLabel={t("common.retry")}
            onRetry={() => cases.refetch()}
          />
        )}
        {cases.data && cases.data.length === 0 && (
          <EmptyState icon="ListChecks" title={t("evalsTab.empty.title")} body={t("evalsTab.empty.text")} />
        )}
        {cases.data && cases.data.length > 0 && (
          <div style={s.list}>
            {cases.data.map((c) => (
              <CaseRow key={c.id} item={c} onEdit={(caseId) => setEditor({ caseId })} />
            ))}
          </div>
        )}
      </section>

      {dialogOpen && (
        <RunEvalsDialog
          agents={[{ agentId: agent.id, name: agent.name, activeCases }]}
          pending={start.isPending}
          onConfirm={confirmRun}
          onClose={() => setDialogOpen(false)}
        />
      )}
      {editor && (
        <CaseEditor agentId={agent.id} agentName={agent.name} caseId={editor.caseId} onClose={() => setEditor(null)} />
      )}
    </div>
  );
}
