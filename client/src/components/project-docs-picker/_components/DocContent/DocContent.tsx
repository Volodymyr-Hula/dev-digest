/* DocContent — one repo doc fetched and rendered as (safe) Markdown, with its
   loading and error states. Shared by the preview drawer and the Project Context page. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Markdown, Skeleton } from "@devdigest/ui";
import { useProjectDocContent } from "@/lib/hooks/project-context";

export function DocContent({ repoId, path }: { repoId: string; path: string }) {
  const t = useTranslations("projectContext");
  const tCommon = useTranslations("common");
  const content = useProjectDocContent(repoId, path);

  if (content.data) return <Markdown>{content.data.content}</Markdown>;
  if (content.isError) {
    return (
      <ErrorState
        title={t("drawer.errorTitle")}
        body={t("drawer.errorBody")}
        retryLabel={tCommon("actions.retry")}
        onRetry={() => content.refetch()}
      />
    );
  }
  return (
    <div role="status" aria-label={t("drawer.loading")}>
      <Skeleton height={160} />
    </div>
  );
}
