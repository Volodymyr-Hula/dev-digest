/* TourSkeleton — placeholder section cards while the tour request is loading. */
import React from "react";
import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { s } from "./styles";

const CARDS = 3;

export function TourSkeleton() {
  const t = useTranslations("onboarding");
  return (
    <div role="status" aria-busy="true" aria-label={t("page.loading")} style={s.stack}>
      {Array.from({ length: CARDS }).map((_, i) => (
        <Skeleton key={i} height={140} style={s.card} />
      ))}
    </div>
  );
}
