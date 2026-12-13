/* CompareModal — two eval runs side by side: run info, metric deltas, prompt diff, config and case changes.
   The server decides which run is the base, so everything renders from `comparison.base` / `.target`. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { FocusModal } from "@/components/focus-modal";
import { useEvalCompare } from "@/lib/hooks";
import { CaseChanges } from "./_components/CaseChanges";
import { ConfigChanges } from "./_components/ConfigChanges";
import { MetricsGrid } from "./_components/MetricsGrid";
import { PromptDiff } from "./_components/PromptDiff";
import { RunSummary } from "./_components/RunSummary";
import { s } from "./styles";

export function CompareModal({ baseId, targetId, onClose }: { baseId: string; targetId: string; onClose: () => void }) {
  const t = useTranslations("eval.compare");
  const tc = useTranslations("eval.common");
  const { data, isLoading, isError, refetch } = useEvalCompare(baseId, targetId);

  const title = data
    ? `${t("title")} · ${tc("promptVersionValue", { version: data.base.agent_version })} → ${tc("promptVersionValue", { version: data.target.agent_version })}`
    : t("title");

  const hasMetrics = !!data && data.common_cases > 0 && !!data.base_metrics && !!data.target_metrics;
  const promptsIdentical = !!data && data.base_prompt === data.target_prompt;

  return (
    <FocusModal
      width={880}
      title={title}
      ariaLabel={t("dialogLabel")}
      closeLabel={t("closeLabel")}
      onClose={onClose}
      footer={
        <Button kind="secondary" onClick={onClose}>
          {tc("close")}
        </Button>
      }
    >
      {isLoading && (
        <div style={s.loading} aria-busy="true" aria-label={tc("loading")}>
          <Skeleton height={90} />
          <Skeleton height={90} />
          <Skeleton height={180} />
        </div>
      )}
      {isError && <ErrorState title={t("loadError")} onRetry={() => refetch()} retryLabel={tc("retry")} />}
      {data && (
        <div style={s.body}>
          <div style={s.warnings}>
            {data.dataset_mismatch && (
              <Warning>
                {t("datasetMismatch", {
                  base: data.base.dataset_version,
                  target: data.target.dataset_version,
                  count: data.common_cases,
                })}
              </Warning>
            )}
            {data.common_cases === 0 && <Warning>{t("noCommonCases")}</Warning>}
            {data.base.status === "partial" && (
              <Warning>{t("erroredCases", { count: data.base.cases_errored, side: t("sideBase") })}</Warning>
            )}
            {data.target.status === "partial" && (
              <Warning>{t("erroredCases", { count: data.target.cases_errored, side: t("sideTarget") })}</Warning>
            )}
          </div>
          <RunSummary base={data.base} target={data.target} />
          {hasMetrics && (
            <MetricsGrid
              base={data.base_metrics!}
              target={data.target_metrics!}
              deltas={data.deltas_pp}
              baseCost={data.base.cost_usd}
              targetCost={data.target.cost_usd}
              costDelta={data.cost_delta_usd}
            />
          )}
          <PromptDiff basePrompt={data.base_prompt} targetPrompt={data.target_prompt} />
          <ConfigChanges changes={data.config_changes} promptsIdentical={promptsIdentical} />
          <div style={s.changes}>
            <CaseChanges kind="regressed" cases={data.regressed} />
            <CaseChanges kind="fixed" cases={data.fixed} />
          </div>
        </div>
      )}
    </FocusModal>
  );
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" style={s.warning}>
      <Icon.AlertTriangle size={16} style={s.warningIcon} />
      <span>{children}</span>
    </div>
  );
}
