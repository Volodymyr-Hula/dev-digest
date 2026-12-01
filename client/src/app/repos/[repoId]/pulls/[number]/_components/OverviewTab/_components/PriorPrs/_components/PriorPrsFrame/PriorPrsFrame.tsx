/* PriorPrsFrame — the shared chrome of every PriorPrs state: the labelled
   section with its title. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";

export function PriorPrsFrame({ children }: { children: React.ReactNode }) {
  const t = useTranslations("blast");

  return (
    <section data-testid="prior-prs" aria-label={t("priorPrs.title")}>
      <SectionLabel icon="History">{t("priorPrs.title")}</SectionLabel>
      {children}
    </section>
  );
}
