"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { IntentPanel } from "./_components/IntentPanel";
import { BlastRadiusPanel } from "./_components/BlastRadiusPanel";
import { PriorPrs } from "./_components/PriorPrs";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
  repoId: string;
  /** "owner/repo"; null until the repo is loaded. */
  repoFullName: string | null;
  headSha: string | null | undefined;
}

export function OverviewTab({ prId, prBody, repoId, repoFullName, headSha }: OverviewTabProps) {
  return (
    <>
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
