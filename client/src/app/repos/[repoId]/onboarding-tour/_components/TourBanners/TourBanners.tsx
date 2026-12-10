/* TourBanners — notices above the tour: last generation failed (with Retry),
   repo not indexed (link to start indexing), tour built from an older index (with
   Regenerate) and tour built from a partial index. Presentational: the view owns
   the generation state. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Icon, resolveHref } from "@devdigest/ui";
import type { OnboardingResponse } from "@devdigest/shared";
import { INDEX_LINK_HREF } from "@/app/repos/[repoId]/onboarding-tour/constants";
import { shortSha } from "@/app/repos/[repoId]/onboarding-tour/helpers";
import { s } from "./styles";

export function TourBanners({
  data,
  repoId,
  generating,
  onGenerate,
}: {
  data: OnboardingResponse;
  repoId: string;
  /** A generation is queued or running (or being started). */
  generating: boolean;
  onGenerate: () => void;
}) {
  const t = useTranslations("onboarding");
  const { tour, generation, index } = data;
  const notIndexed = index.files_indexed === 0;
  const failed = generation?.status === "failed" && !generating ? generation : null;
  const outdated = tour != null && tour.meta.indexed_sha !== index.last_indexed_sha;
  const partial = tour != null && (tour.meta.index_status === "partial" || tour.meta.index_status === "degraded");

  return (
    <>
      {notIndexed && (
        <div role="status" style={s.banner}>
          <Icon.Info size={14} aria-hidden="true" style={s.icon} />
          <div style={s.text}>
            {t("banners.notIndexed.title")}{" "}
            <Link href={resolveHref(INDEX_LINK_HREF, repoId)} style={s.link}>
              {t("banners.notIndexed.link")}
            </Link>
          </div>
        </div>
      )}
      {failed && (
        <div role="alert" style={{ ...s.banner, ...s.bannerError }}>
          <Icon.AlertTriangle size={14} aria-hidden="true" style={s.icon} />
          <div style={s.text}>
            <strong>{t("banners.failed.title")}</strong>
            <div>{t(`banners.failed.codes.${failed.error_code ?? "unknown"}`)}</div>
            {failed.error && <div style={s.detail}>{t("banners.failed.details", { error: failed.error })}</div>}
          </div>
          <Button size="sm" icon="RefreshCw" onClick={onGenerate} disabled={notIndexed}>
            {t("banners.failed.retry")}
          </Button>
        </div>
      )}
      {outdated && (
        <div role="status" style={s.banner}>
          <Icon.Clock size={14} aria-hidden="true" style={s.icon} />
          <div style={s.text}>
            {t("banners.outdated", { sha: tour.meta.indexed_sha ? shortSha(tour.meta.indexed_sha) : "—" })}
          </div>
          <Button size="sm" icon="RefreshCw" onClick={onGenerate} disabled={generating || notIndexed}>
            {t("actions.regenerate")}
          </Button>
        </div>
      )}
      {partial && (
        <div role="status" style={s.banner}>
          <Icon.Info size={14} aria-hidden="true" style={s.icon} />
          <div style={s.text}>{t("banners.partial")}</div>
        </div>
      )}
    </>
  );
}
