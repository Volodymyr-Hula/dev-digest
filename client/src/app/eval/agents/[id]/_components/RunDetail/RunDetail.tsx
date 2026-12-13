/* RunDetail — one set run in a modal: its record, the configuration it ran with and the result of
   every case, all read from the run's own snapshot. A running run refetches when the dashboard's
   progress moves. Every string from the model, the diff or the prompt renders as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { EvalRunRecord } from "@devdigest/shared";
import { FocusModal } from "@/components/focus-modal";
import { EvalRunStatusBadge } from "@/components/eval-run-status";
import { METRICS, formatMetric, formatRunTime } from "@/lib/eval-format";
import { formatUsd } from "@/lib/format";
import { useEvalRun } from "@/lib/hooks";
import { useRefetchOnRunProgress } from "@/lib/hooks/use-refetch-on-run-progress";
import { CaseResultCard } from "./_components/CaseResultCard";
import { RunConfig } from "./_components/RunConfig";
import { s } from "./styles";

const MODAL_WIDTH = 920;

interface RunDetailProps {
  runId: string;
  /** The dashboard's running run, if any: its progress tells when this run's detail is stale. */
  running: EvalRunRecord | null;
  onClose: () => void;
}

export function RunDetail({ runId, running, onClose }: RunDetailProps) {
  const t = useTranslations("eval.agentDashboard.runDetail");
  const tc = useTranslations("eval.common");
  const th = useTranslations("eval.agentDashboard.history");
  const { data, isLoading, isError, refetch } = useEvalRun(runId);

  // Refetch when this run's progress or running state moves (at most once per dashboard poll).
  useRefetchOnRunProgress(running?.id === runId ? running : null, refetch);

  const facts: [string, React.ReactNode][] = data
    ? [
        [tc("status"), <EvalRunStatusBadge key="status" status={data.status} />],
        [tc("model"), data.model],
        [tc("promptVersion"), tc("promptVersionValue", { version: data.agent_version })],
        [tc("datasetVersion"), tc("datasetVersionValue", { version: data.dataset_version })],
        [tc("trials"), String(data.trials)],
        ...METRICS.map((m): [string, React.ReactNode] => [tc(`metrics.${m}`), formatMetric(data[m])]),
        [th("columns.cases"), `${data.cases_passed}/${data.cases_total}`],
        [tc("cost"), formatUsd(data.cost_usd)],
      ]
    : [];

  const title = data ? t("title", { time: formatRunTime(data.ran_at) }) : tc("loading");

  return (
    <FocusModal
      width={MODAL_WIDTH}
      title={title}
      ariaLabel={title}
      closeLabel={t("closeLabel")}
      onClose={onClose}
    >
      {isLoading && (
        <div style={s.loading} aria-busy="true" aria-label={tc("loading")}>
          <Skeleton height={70} />
          <Skeleton height={140} />
          <Skeleton height={140} />
        </div>
      )}
      {isError && !data && <ErrorState title={t("loadError")} retryLabel={tc("retry")} onRetry={() => refetch()} />}
      {data && (
        <div style={s.body}>
          {isError && <ErrorState title={t("loadError")} retryLabel={tc("retry")} onRetry={() => refetch()} />}
          <dl style={s.facts}>
            {facts.map(([term, value]) => (
              <div key={term} style={s.fact}>
                <dt style={s.term}>{term}</dt>
                <dd className="tnum" style={s.value}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div style={s.progress}>
            {t("executions", { done: data.executions_done, total: data.executions_total })}
            {data.skills_changed && <span style={s.mark}> · {tc("skillsChanged")}</span>}
          </div>
          {data.error && <div role="alert" style={s.error}>{t("error", { message: data.error })}</div>}

          <RunConfig config={data.config} />

          <section aria-label={t("results")}>
            <SectionLabel icon="ListChecks">{t("results")}</SectionLabel>
            {data.results.length === 0 ? (
              <div style={s.muted}>{t("noResults")}</div>
            ) : (
              <ul style={s.results}>
                {data.results.map((r) => (
                  <li key={r.case_id}>
                    <CaseResultCard result={r} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </FocusModal>
  );
}
