/* RunUnavailable — the results page without data: not found (404, or 422 for a malformed id),
   load error with retry, or loading. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { configureHref } from "@/app/repos/[repoId]/multi-agent/[runId]/helpers";
import { s } from "./styles";

export function RunUnavailable({
  repoId,
  error,
  onRetry,
}: {
  repoId: string;
  error: Error | null;
  onRetry: () => void;
}) {
  const t = useTranslations("runs");

  if (error instanceof ApiError && (error.status === 404 || error.status === 422)) {
    return (
      <EmptyState
        icon="Users"
        title={t("results.notFound.title")}
        body={
          <>
            <div>{t("results.notFound.body")}</div>
            <Link href={configureHref(repoId)} style={s.link}>
              {t("results.notFound.cta")}
            </Link>
          </>
        }
      />
    );
  }

  if (error) {
    return (
      <ErrorState
        fullScreen
        title={t("results.loadError.title")}
        body={error.message}
        onRetry={onRetry}
        retryLabel={t("results.loadError.retry")}
      />
    );
  }

  return (
    <div role="status" aria-label={t("results.loading")} style={s.loading}>
      <Skeleton height={28} width={420} />
      <Skeleton height={16} width={300} />
      <Skeleton height={240} />
    </div>
  );
}
