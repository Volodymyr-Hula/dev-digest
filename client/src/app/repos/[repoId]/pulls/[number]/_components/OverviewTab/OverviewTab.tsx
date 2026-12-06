"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { usePrReviews, usePrRuns } from "@/lib/hooks/reviews";
import { IntentPanel } from "./_components/IntentPanel";
import { BlastRadiusPanel } from "./_components/BlastRadiusPanel";
import { PriorPrs } from "./_components/PriorPrs";
import { PrBriefSection } from "./_components/PrBriefSection";
import { VerdictBanner } from "../VerdictBanner";
import { countBlockers, selectLatestVerdictReview } from "./helpers";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
  repoId: string;
  /** "owner/repo"; null until the repo is loaded. */
  repoFullName: string | null;
  headSha: string | null | undefined;
  /** Paths of the PR's changed files (the brief links only to these). */
  changedPaths: string[];
  /** Open a file (and line) of the PR in the Files changed tab. */
  onOpenFile: (file: string, line: number | null) => void;
}

export function OverviewTab({
  prId,
  prBody,
  repoId,
  repoFullName,
  headSha,
  changedPaths,
  onOpenFile,
}: OverviewTabProps) {
  const { data: reviews } = usePrReviews(prId);
  const { data: runs } = usePrRuns(prId);
  const latest = selectLatestVerdictReview(reviews ?? [], runs ?? []);

  const verdictBanner =
    latest && latest.review.verdict ? (
      <VerdictBanner
        verdict={latest.review.verdict}
        summary={latest.review.summary}
        score={latest.review.score}
        findingsCount={latest.review.findings.length}
        blockers={countBlockers(latest.review.findings)}
        agentName={latest.review.agent_name}
        usage={latest.run}
      />
    ) : null;

  return (
    <>
      <PrBriefSection
        prId={prId}
        changedPaths={changedPaths}
        onOpenFile={onOpenFile}
        verdictBanner={verdictBanner}
      />
      <IntentPanel prId={prId} />
      <BlastRadiusPanel prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />
      <PriorPrs prId={prId} repoFullName={repoFullName} />
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
