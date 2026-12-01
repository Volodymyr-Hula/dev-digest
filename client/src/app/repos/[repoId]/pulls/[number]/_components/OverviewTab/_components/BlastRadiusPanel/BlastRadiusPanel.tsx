/* BlastRadiusPanel — what a PR can break downstream: the changed symbols, who
   calls them, and the endpoints/crons reached. Reads the persistent index
   (never an LLM). States: loading skeleton, error with retry, empty ("no
   downstream callers", only when not degraded), degraded badge above the data
   (with a resync for fixable reasons), then summary row + tree.
   `view` is the Tree/Graph state; the Graph is rendered by BlastGraph. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { useBlastRadius } from "@/lib/hooks";
import { BlastGraph } from "./_components/BlastGraph";
import { BlastSummary } from "./_components/BlastSummary";
import { BlastTree } from "./_components/BlastTree";
import { DegradedBadge } from "./_components/DegradedBadge";
import { BLAST_VIEWS, ENABLED_VIEWS, type BlastView } from "./constants";
import { countsOf, sortDownstream } from "./helpers";
import { s } from "./styles";
import { useResyncWatch } from "./useResyncWatch";

export function BlastRadiusPanel({
  prId,
  repoId,
  repoFullName,
  headSha,
}: {
  prId: string | null;
  repoId: string;
  /** "owner/repo"; null until the repo is loaded (callers then render without links). */
  repoFullName: string | null;
  headSha: string | null | undefined;
}) {
  const t = useTranslations("blast");
  const { data, isLoading, isError, refetch } = useBlastRadius(prId);
  const [view, setView] = React.useState<BlastView>("tree");
  const watch = useResyncWatch(repoId, prId ?? "");

  if (!prId) return null;

  const frame = (children: React.ReactNode) => (
    <section data-testid="blast-panel" aria-label={t("title")}>
      <SectionLabel icon="GitBranch">{t("title")}</SectionLabel>
      {children}
    </section>
  );

  if (isLoading) {
    return frame(
      <div data-testid="blast-loading" role="status" aria-label={t("loading")}>
        <Skeleton height={96} />
      </div>,
    );
  }

  if (isError || !data) {
    return frame(
      <ErrorState title={t("error")} onRetry={() => refetch()} retryLabel={t("retry")} />,
    );
  }

  const counts = countsOf(data);
  const downstream = sortDownstream(data.downstream);

  if (counts.callers === 0 && !data.degraded) {
    return frame(
      <div data-testid="blast-empty" style={s.panel}>
        <EmptyState icon="GitBranch" title={t("noDownstream", { count: counts.symbols })} />
      </div>,
    );
  }

  return frame(
    <div style={s.panel}>
      {data.degraded && (
        <DegradedBadge
          reason={data.reason}
          repoId={repoId}
          watching={watch.watching}
          onResynced={watch.begin}
        />
      )}
      <div style={s.topRow}>
        <BlastSummary counts={counts} />
        <span style={s.spacer} />
        <div role="group" aria-label={t("view.label")} style={s.toggle}>
          {BLAST_VIEWS.map((v) => (
            <Button
              key={v}
              size="sm"
              kind="tertiary"
              active={view === v}
              aria-pressed={view === v}
              disabled={!ENABLED_VIEWS.includes(v)}
              onClick={() => setView(v)}
            >
              {t(`view.${v}`)}
            </Button>
          ))}
        </div>
      </div>
      {view === "graph" && (
        <BlastGraph downstream={downstream} repoFullName={repoFullName} headSha={headSha} />
      )}
      {view === "tree" && (
        <BlastTree
          downstream={downstream}
          limit={data.limits?.max_callers_per_symbol}
          repoFullName={repoFullName}
          headSha={headSha}
        />
      )}
    </div>,
  );
}
