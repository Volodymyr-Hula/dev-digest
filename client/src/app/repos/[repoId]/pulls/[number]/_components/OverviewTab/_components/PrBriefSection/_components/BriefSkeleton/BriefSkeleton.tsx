/* BriefSkeleton — placeholder for the summary, risk areas and review focus blocks while a brief is generated. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { s } from "./styles";

export function BriefSkeleton() {
  const t = useTranslations("brief");
  return (
    <div data-testid="brief-skeleton" role="status" aria-busy="true" aria-label={t("loading")} style={s.wrap}>
      <Skeleton height={14} width="92%" />
      <Skeleton height={14} width="70%" />
      <div style={s.row}>
        <Skeleton height={96} />
        <Skeleton height={96} />
      </div>
      <Skeleton height={64} />
    </div>
  );
}
