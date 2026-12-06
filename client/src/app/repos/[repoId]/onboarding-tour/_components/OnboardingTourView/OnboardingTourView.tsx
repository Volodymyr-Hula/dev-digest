/* OnboardingTourView — /repos/:repoId/onboarding-tour: header, banners and the
   tour (table of contents + five collapsible section cards), one state at a time:
   loading, load error, repo not found, no tour yet, or the tour. Polls while a
   generation job is queued or running and keeps showing the previous tour then
   (spec: specs/onboarding-tour.md). */
"use client";

import React from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ErrorState } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { ApiError } from "@/lib/api";
import { isOnboardingGenerationActive, useGenerateOnboarding, useOnboarding } from "@/lib/hooks/onboarding";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { SECTION_IDS } from "@/app/repos/[repoId]/onboarding-tour/constants";
import { ArchitectureSection } from "../ArchitectureSection";
import { FileList } from "../FileList";
import { FirstTasks } from "../FirstTasks";
import { ReadingPath } from "../ReadingPath";
import { RunSteps } from "../RunSteps";
import { SectionCard } from "../SectionCard";
import { TourBanners } from "../TourBanners";
import { TourEmptyState } from "../TourEmptyState";
import { TourHeader } from "../TourHeader";
import { TourSkeleton } from "../TourSkeleton";
import { TourToc } from "../TourToc";
import { s } from "./styles";

export function OnboardingTourView() {
  const t = useTranslations("onboarding");
  const { repoId } = useParams<{ repoId: string }>();
  const { repos } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const { data, isLoading, isError, error, refetch } = useOnboarding(repoId);
  const generate = useGenerateOnboarding(repoId);

  const tour = data?.tour ?? null;
  const hasTour = tour != null;

  // Open on a section fragment (`#run-locally`): scroll to it once the cards exist.
  const scrolledToHash = React.useRef(false);
  React.useEffect(() => {
    if (!hasTour || scrolledToHash.current) return;
    scrolledToHash.current = true;
    const id = window.location.hash.slice(1);
    if ((SECTION_IDS as readonly string[]).includes(id)) document.getElementById(id)?.scrollIntoView();
  }, [hasTour]);

  const repoFullName = repos.find((r) => r.id === repoId)?.full_name ?? null;
  const repoName = repoFullName ?? t("page.repoFallback");
  const crumb = [{ label: repoName }, { label: t("page.crumb") }];

  if (repoNotFound || (error instanceof ApiError && error.status === 404)) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.page}>
          <RepoNotFound />
        </div>
      </AppShell>
    );
  }

  const generating = generate.isPending || isOnboardingGenerationActive(data);
  const notIndexed = data?.index.files_indexed === 0;
  // Mutation failures (409 generation_active / not_indexed, 5xx) are toasted by the global MutationCache handler.
  const runGenerate = () => generate.mutate();
  const sha = tour?.meta.indexed_sha ?? null;

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <TourHeader
          repoName={repoName}
          tour={tour}
          generating={generating}
          generateDisabled={notIndexed}
          onGenerate={runGenerate}
        />

        {isLoading && <TourSkeleton />}
        {!data && isError && !isLoading && (
          <ErrorState
            title={t("page.loadError.title")}
            onRetry={() => refetch()}
            retryLabel={t("page.loadError.retry")}
          />
        )}

        {data && (
          <>
            <TourBanners data={data} repoId={repoId} generating={generating} onGenerate={runGenerate} />
            {tour ? (
              <div style={s.layout}>
                <TourToc />
                {/* Keyed on the tour version so a newly generated tour remounts the cards expanded (EC-16). */}
                <div key={tour.meta.generated_at} style={s.cards}>
                  <SectionCard id="architecture" icon="Workflow" empty={!tour.architecture.summary.trim() && !tour.architecture.diagram}>
                    <ArchitectureSection summary={tour.architecture.summary} diagram={tour.architecture.diagram} />
                  </SectionCard>
                  <SectionCard id="critical-paths" icon="Activity" empty={tour.critical_paths.length === 0}>
                    <FileList items={tour.critical_paths} repoFullName={repoFullName} sha={sha} />
                  </SectionCard>
                  <SectionCard
                    id="run-locally"
                    icon="Command"
                    empty={tour.run_steps.length === 0 || tour.meta.setup_sources.length === 0}
                    emptyText={tour.meta.setup_sources.length === 0 ? t("section.noSetup") : undefined}
                  >
                    <RunSteps steps={tour.run_steps} />
                  </SectionCard>
                  <SectionCard id="reading-path" icon="ListChecks" empty={tour.reading_path.length === 0}>
                    <ReadingPath items={tour.reading_path} repoFullName={repoFullName} sha={sha} />
                  </SectionCard>
                  <SectionCard id="first-tasks" icon="Target" empty={tour.first_tasks.length === 0}>
                    <FirstTasks tasks={tour.first_tasks} repoFullName={repoFullName} sha={sha} />
                  </SectionCard>
                </div>
              </div>
            ) : (
              <TourEmptyState generating={generating} disabled={notIndexed} onGenerate={runGenerate} />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
