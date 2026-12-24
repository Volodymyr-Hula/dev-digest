/* /ci-runs — the agent reviews that ran in CI. Stored runs come from useCiRuns;
   useCiSync reads new ones from GitHub on mount, every 60 s and on Refresh. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { CiRunsTable } from "@/components/ci-runs-table";
import { CiSyncBanner } from "@/components/ci-sync-banner";
import { useCiRuns, useCiSync } from "@/lib/hooks/ci";
import { RunFilters } from "./_components/RunFilters";
import { DEFAULT_FILTERS, NO_FILTERS, type FilterValues } from "./constants";
import { toRunFilters } from "./helpers";
import { s } from "./styles";

export function CiRunsView() {
  const t = useTranslations("ci");
  const [filters, setFilters] = React.useState<FilterValues>(DEFAULT_FILTERS);
  const sync = useCiSync();
  const runs = useCiRuns(toRunFilters(filters));
  // Only an empty result needs to know whether any run is stored at all.
  const nothingShown = runs.data?.length === 0;
  const stored = useCiRuns({}, { enabled: nothingShown });

  const loading = (
    <div style={s.skeletons}>
      <Skeleton height={44} />
      <Skeleton height={44} />
      <Skeleton height={44} />
    </div>
  );
  const loadError = (retry: () => void) => (
    <ErrorState title={t("runs.loadErrorTitle")} retryLabel={t("runs.retry")} onRetry={retry} />
  );

  let content: React.ReactNode;
  if (!runs.data) {
    content = runs.isError ? loadError(() => void runs.refetch()) : loading;
  } else if (!nothingShown) {
    content = <CiRunsTable runs={runs.data} />;
  } else if (!stored.data) {
    content = stored.isError ? loadError(() => void stored.refetch()) : loading;
  } else if (stored.data.length === 0) {
    content = (
      <EmptyState
        icon="Workflow"
        title={t("runs.emptyTitle")}
        body={
          <div style={s.stateBody}>
            <span>{t("runs.emptyBody")}</span>
            <Link href="/agents" style={s.agentsLink}>
              {t("runs.emptyAction")}
            </Link>
          </div>
        }
      />
    );
  } else {
    content = (
      <EmptyState
        icon="Search"
        title={t("runs.noMatchTitle")}
        body={
          <div style={s.stateBody}>
            <span>{t("runs.noMatchBody")}</span>
            <Button kind="secondary" size="sm" onClick={() => setFilters(NO_FILTERS)}>
              {t("runs.clearFilters")}
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <AppShell crumb={[{ label: t("page.crumb") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("runs.title")}</h1>
            <p style={s.subtitle}>{t("runs.subtitle")}</p>
          </div>
          <div style={s.refresh}>
            <Button kind="secondary" size="sm" icon="RefreshCw" loading={sync.isFetching} onClick={() => void sync.refetch()}>
              {sync.isFetching ? t("runs.refreshing") : t("runs.refresh")}
            </Button>
            <span style={s.hint}>{t("runs.autoRefresh")}</span>
          </div>
        </div>

        <CiSyncBanner requestFailed={sync.isError} failed={sync.data?.failed ?? []} />
        <RunFilters value={filters} onChange={setFilters} />
        {content}
      </div>
    </AppShell>
  );
}
