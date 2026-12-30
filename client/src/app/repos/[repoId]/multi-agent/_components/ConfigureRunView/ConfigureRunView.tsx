/* ConfigureRunView — pick a PR (kept in ?pr=<number>), tick agents, see the estimated time and
   cost, start a multi-agent run and open its results page. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { enabledIds, toggleId } from "@/lib/agent-selection";
import { useAgents } from "@/lib/hooks/agents";
import { usePulls } from "@/lib/hooks/core";
import {
  useAgentRunEstimates,
  useLatestMultiAgentRun,
  useStartMultiAgentRun,
} from "@/lib/hooks/multi-agent";
import { useRepoNotFound } from "@/lib/repo-context";
import { estimateTotals } from "@/lib/run-estimates";
import { AgentOption } from "./_components/AgentOption";
import { PrSelect } from "./_components/PrSelect";
import { RunSummaryBar } from "./_components/RunSummaryBar";
import { s } from "./styles";

export function ConfigureRunView() {
  const t = useTranslations("runs");
  const router = useRouter();
  const search = useSearchParams();
  const { repoId } = useParams<{ repoId: string }>();
  const repoNotFound = useRepoNotFound(repoId);
  const pulls = usePulls(repoId);
  const agents = useAgents();
  const estimates = useAgentRunEstimates();
  const start = useStartMultiAgentRun();

  const prParam = search.get("pr");
  const pr = pulls.data?.find((p) => String(p.number) === prParam);
  const prId = pr?.id ?? null;
  const latest = useLatestMultiAgentRun(prId).data?.latest;

  // Ticks belong to one PR; a null list means "exactly the enabled agents".
  const [ticks, setTicks] = React.useState<{ pr: string | null; ids: string[] | null }>({
    pr: prParam,
    ids: null,
  });
  // Another PR in the URL (select, back/forward) resets them, during render.
  if (ticks.pr !== prParam) setTicks({ pr: prParam, ids: null });

  const all = agents.data ?? [];
  const selected = ticks.ids ?? enabledIds(all);
  const ticked = all.filter((a) => selected.includes(a.id)).map((a) => a.id);
  const setIds = (ids: string[]) => setTicks({ pr: prParam, ids });

  const selectPr = (number: string) => {
    const sp = new URLSearchParams(search.toString());
    if (number) sp.set("pr", number);
    else sp.delete("pr");
    router.replace(`/repos/${repoId}/multi-agent${sp.toString() ? `?${sp.toString()}` : ""}`);
  };

  // A rejected request leaves the screen as it is; the global toast shows why.
  const run = () => {
    if (!prId || ticked.length === 0) return;
    start.mutate(
      { prId, agentIds: ticked },
      {
        onSuccess: (res) => {
          if (res.multi_agent_run_id) {
            router.push(`/repos/${repoId}/multi-agent/${res.multi_agent_run_id}`);
          }
        },
      },
    );
  };

  const crumb = [{ label: t("configure.crumb") }, { label: t("configure.crumbCurrent") }];
  const prsFailed = pulls.isError && !pulls.data;
  const agentsFailed = agents.isError && !agents.data;
  const loading = agents.isLoading || (prParam != null && pulls.isLoading);

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  if (prsFailed || agentsFailed) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          fullScreen
          title={t(prsFailed ? "configure.loadError.prs" : "configure.loadError.agents")}
          retryLabel={t("configure.loadError.retry")}
          onRetry={() => {
            if (prsFailed) pulls.refetch();
            if (agentsFailed) agents.refetch();
          }}
        />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <h1 style={s.title}>{t("configure.title")}</h1>
        <p style={s.subtitle}>{t("configure.subtitle")}</p>

        <div style={s.stepHead}>
          <span aria-hidden style={s.stepNumber}>
            1
          </span>
          <h2 style={s.stepTitle}>{t("configure.prLabel")}</h2>
        </div>
        <div style={s.stepBody}>
          <PrSelect
            pulls={pulls.data}
            value={pr ? String(pr.number) : ""}
            loading={pulls.isLoading}
            onChange={selectPr}
          />
        </div>

        <div style={s.stepHead}>
          <span aria-hidden style={s.stepNumber}>
            2
          </span>
          <h2 style={s.stepTitle}>{t("configure.agentsLabel")}</h2>
          {pr && all.length > 0 && (
            <span style={s.stepActions}>
              <button
                type="button"
                style={s.textButton}
                // Ticks every enabled agent; a hand-ticked disabled one stays ticked.
                onClick={() => setIds([...new Set([...ticked, ...enabledIds(all)])])}
              >
                {t("configure.selectAll")}
              </button>
              <button type="button" style={s.textButton} onClick={() => setIds([])}>
                {t("configure.clear")}
              </button>
            </span>
          )}
        </div>
        <div style={s.stepBody}>
          {loading ? (
            <div role="status" aria-label={t("configure.agentsLoading")}>
              <Skeleton height={200} />
            </div>
          ) : !pr ? (
            <div style={s.placeholder}>
              <EmptyState
                icon="GitPullRequest"
                title={t("configure.pickPr.title")}
                body={t("configure.pickPr.body")}
              />
            </div>
          ) : all.length === 0 ? (
            <EmptyState
              icon="Cpu"
              title={t("configure.noAgents.title")}
              body={t("configure.noAgents.body")}
              cta={t("configure.noAgents.cta")}
              onCta={() => router.push("/agents")}
            />
          ) : (
            <ul aria-label={t("configure.agentsLabel")} style={s.list}>
              {all.map((a) => (
                <AgentOption
                  key={a.id}
                  agent={a}
                  checked={ticked.includes(a.id)}
                  estimate={estimates.data?.find((e) => e.agent_id === a.id)}
                  onToggle={() => setIds(toggleId(ticked, a.id))}
                />
              ))}
            </ul>
          )}

          <RunSummaryBar
            count={ticked.length}
            disabled={!prId || ticked.length === 0}
            pending={start.isPending}
            totals={pr && ticked.length > 0 ? estimateTotals(ticked, estimates.data ?? []) : null}
            onRun={run}
          />

          {pr && latest && (
            <Link href={`/repos/${repoId}/multi-agent/${latest.id}`} style={s.latest}>
              <Icon.ArrowRight size={13} />
              {t("configure.latestRun")}
            </Link>
          )}
        </div>
      </div>
    </AppShell>
  );
}
