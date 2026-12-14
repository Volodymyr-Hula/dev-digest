/* AgentEvalDashboard — /eval/agents/:id. Period (?days=) and the open run (?run=) live in the URL;
   the selection for "Compare" and the dialogs are local. The dashboard polls through its hook. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Icon, SelectInput, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { EvalMetricCards } from "@/components/eval-metric-cards";
import { RunEvalsDialog } from "@/components/run-evals-dialog";
import { EVAL_PERIODS } from "@/lib/eval-format";
import { useCancelEvalRun, useEvalAgentDashboard, useStartEvalRun } from "@/lib/hooks";
import { parseDays, pruneSelection, toggleSelection, withParam } from "@/app/eval/agents/[id]/helpers";
import { CompareModal } from "../CompareModal";
import { DropBanner } from "../DropBanner";
import { MetricTrendChart } from "../MetricTrendChart";
import { RunDetail } from "../RunDetail";
import { RunHistory } from "../RunHistory";
import { RunProgress } from "./_components/RunProgress";
import { s } from "./styles";

export function AgentEvalDashboard() {
  const t = useTranslations("eval");
  const ta = useTranslations("agents");
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const days = parseDays(search.get("days"));
  const runId = search.get("run");

  const { data, isLoading, isError, refetch } = useEvalAgentDashboard(id, days);
  const start = useStartEvalRun();
  const cancel = useCancelEvalRun();
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [comparing, setComparing] = React.useState<{ baseId: string; targetId: string } | null>(null);

  // A run that leaves the period or the list (or stops being comparable) is dropped from the selection.
  const runs = data?.runs;
  const selection = runs ? pruneSelection(selected, runs) : selected;

  const go = (query: string) => router.replace(query ? `/eval/agents/${id}?${query}` : `/eval/agents/${id}`);
  const setParam = (key: string, value: string | null) => go(withParam(search.toString(), key, value));

  const running = data?.running ?? null;
  const activeCases = data?.active_cases ?? 0;
  const noCases = !!data && activeCases === 0;
  const agentName = data?.agent.name ?? t("common.agent");
  const crumb = [
    { label: ta("list.breadcrumbLab") },
    { label: t("dashboard.title"), href: "/eval" },
    { label: agentName },
  ];

  const confirmRun = (trials: number) =>
    start.mutate({ agentId: id, trials }, { onSuccess: () => setDialogOpen(false) });

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <Link href="/eval" style={s.back} title={t("agentDashboard.backToAll")}>
          <Icon.ChevronLeft size={16} aria-hidden="true" />
          {t("agentDashboard.allAgents")}
        </Link>

        {isLoading && (
          <div style={s.loading} aria-busy="true" aria-label={t("common.loading")}>
            <Skeleton height={44} width={320} />
            <Skeleton height={110} />
            <Skeleton height={300} />
            <Skeleton height={200} />
          </div>
        )}

        {isError && !data && (
          <ErrorState title={t("common.loadError")} retryLabel={t("common.retry")} onRetry={() => refetch()} />
        )}

        {data && (
          <>
            <div style={s.header}>
              <div style={s.titleBox}>
                <div style={s.titleRow}>
                  <h1 style={s.h1}>{t("agentDashboard.title", { name: data.agent.name })}</h1>
                  <Badge color="var(--text-secondary)" mono>
                    {data.agent.model}
                  </Badge>
                </div>
                <div style={s.sub}>{t("common.activeCasesCount", { count: activeCases })}</div>
              </div>
              <div style={s.actions}>
                <div style={s.periodBox}>
                  <SelectInput
                    mono={false}
                    aria-label={t("agentDashboard.period.label")}
                    value={String(days)}
                    options={EVAL_PERIODS.map((p) => ({ value: String(p), label: t(`agentDashboard.period.${p}`) }))}
                    onChange={(v) => setParam("days", v)}
                  />
                </div>
                {running && (
                  <Button
                    kind="secondary"
                    icon="X"
                    disabled={cancel.isPending}
                    onClick={() => cancel.mutate(running.id)}
                  >
                    {cancel.isPending ? t("evalsTab.cancelling") : t("agentDashboard.cancelRun")}
                  </Button>
                )}
                <Button
                  kind="primary"
                  icon="Play"
                  disabled={!!running || noCases}
                  onClick={() => setDialogOpen(true)}
                >
                  {running ? t("agentDashboard.running") : t("agentDashboard.runEval")}
                </Button>
              </div>
            </div>

            {running && <RunProgress done={running.executions_done} total={running.executions_total} />}
            {noCases && !running && (
              <div style={s.noCases}>
                <span>{t("agentDashboard.noCases")}</span>
                <Link href={`/agents/${id}?tab=evals`} style={s.link}>
                  {t("agentDashboard.configureCases")}
                </Link>
              </div>
            )}

            {/* Keyed by run: a dismissed banner comes back when a newer run drops too. */}
            {data.alerts.length > 0 && (
              <div style={s.banners}>
                {data.alerts.map((a) => (
                  <DropBanner key={`${a.metric}-${data.latest?.id}`} alert={a} />
                ))}
              </div>
            )}

            <EvalMetricCards run={data.latest} deltas={data.deltas_pp} />
            <MetricTrendChart trend={data.trend} />
            <RunHistory
              runs={data.runs}
              selected={selection}
              onToggle={(rid) => setSelected(toggleSelection(selection, rid))}
              onCompare={() => selection.length === 2 && setComparing({ baseId: selection[0]!, targetId: selection[1]! })}
              onOpen={(rid) => setParam("run", rid)}
            />
          </>
        )}
      </div>

      {dialogOpen && data && (
        <RunEvalsDialog
          agents={[{ agentId: id, name: data.agent.name, activeCases }]}
          pending={start.isPending}
          onConfirm={confirmRun}
          onClose={() => setDialogOpen(false)}
        />
      )}
      {runId && <RunDetail runId={runId} running={running} onClose={() => setParam("run", null)} />}
      {comparing && <CompareModal baseId={comparing.baseId} targetId={comparing.targetId} onClose={() => setComparing(null)} />}
    </AppShell>
  );
}
