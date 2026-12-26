/* MultiAgentRunView — /repos/:repoId/multi-agent/:runId. The state comes only from the GET and
   the URL: ?view=columns|tabs&agent=<run_id>&finding=<id>&trace=<run_id>. The page follows the
   run by polling; only the trace drawer opens a live stream. */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { FindingEvalCases } from "@/components/finding-eval-cases";
import { RunTraceDrawer } from "@/components/run-trace-drawer";
import { useMultiAgentRun } from "@/lib/hooks/multi-agent";
import { useActiveRepo } from "@/lib/repo-context";
import { isActive } from "@/app/repos/[repoId]/multi-agent/[runId]/helpers";
import { ColumnsView } from "./_components/ColumnsView";
import { DisagreementBlock } from "./_components/DisagreementBlock";
import { RunHeader } from "./_components/RunHeader";
import { RunUnavailable } from "./_components/RunUnavailable";
import { TabsView } from "./_components/TabsView";
import { s } from "./styles";

export function MultiAgentRunView() {
  const t = useTranslations("runs");
  const { repoId, runId } = useParams<{ repoId: string; runId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { repos } = useActiveRepo();
  const { data, error, refetch } = useMultiAgentRun(runId);
  // Bumped when the finding already in the URL is opened again, so it re-expands and scrolls.
  const [focusSeq, setFocusSeq] = React.useState(0);

  // Several params change in ONE router.replace (a null value removes the param).
  const setParams = (updates: Record<string, string | null>) => {
    const sp = new URLSearchParams(search.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value == null) sp.delete(key);
      else sp.set(key, value);
    }
    const query = sp.toString();
    router.replace(`/repos/${repoId}/multi-agent/${runId}${query ? `?${query}` : ""}`, {
      scroll: false,
    });
  };

  const crumb = [
    { label: t("results.crumb"), href: `/repos/${repoId}/multi-agent` },
    ...(data ? [{ label: t("results.crumbPr", { number: data.pr_number }), mono: true }] : []),
  ];

  // `data` is checked first: a failed background refetch keeps the loaded run on screen.
  if (!data) {
    return (
      <AppShell crumb={crumb}>
        <RunUnavailable repoId={repoId} error={error} onRetry={() => refetch()} />
      </AppShell>
    );
  }

  const view = search.get("view") === "tabs" ? "tabs" : "columns";
  const traced = data.columns.find((c) => c.run_id === search.get("trace"));
  const openTrace = (id: string) => setParams({ trace: id });
  const openFinding = (agentRunId: string, findingId: string) => {
    if (findingId === search.get("finding")) setFocusSeq((n) => n + 1);
    setParams({ view: "tabs", agent: agentRunId, finding: findingId });
  };

  return (
    <AppShell crumb={crumb}>
      <RunHeader
        run={data}
        repoId={repoId}
        view={view}
        onViewChange={(next) => setParams({ view: next, finding: null })}
      />
      <FindingEvalCases>
        <div style={s.content}>
          {view === "columns" ? (
            <ColumnsView columns={data.columns} onOpenFinding={openFinding} onOpenTrace={openTrace} />
          ) : (
            <TabsView
              columns={data.columns}
              agentParam={search.get("agent")}
              findingId={search.get("finding")}
              focusSeq={focusSeq}
              prId={data.pr_id}
              headSha={data.head_sha}
              repoFullName={repos.find((r) => r.id === repoId)?.full_name ?? null}
              onSelect={(id) => setParams({ agent: id, finding: null })}
              onOpenTrace={openTrace}
            />
          )}
          <DisagreementBlock
            columns={data.columns}
            conflicts={data.conflicts}
            onOpenFinding={openFinding}
          />
        </div>
      </FindingEvalCases>

      {traced && (
        <RunTraceDrawer
          key={traced.run_id}
          runId={traced.run_id}
          agentName={traced.agent_name}
          prNumber={data.pr_number}
          findings={traced.findings}
          running={isActive(traced.status)}
          onClose={() => setParams({ trace: null })}
        />
      )}
    </AppShell>
  );
}
