/* PanelFrame — the shared chrome of every BlastRadiusPanel state: the labelled
   section with its title. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";

export function PanelFrame({ children }: { children: React.ReactNode }) {
  const t = useTranslations("blast");

  return (
    <section data-testid="blast-panel" aria-label={t("title")}>
      <SectionLabel icon="GitBranch">{t("title")}</SectionLabel>
      {children}
    </section>
  );
}
