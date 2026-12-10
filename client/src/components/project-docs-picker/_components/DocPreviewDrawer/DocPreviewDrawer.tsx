/* DocPreviewDrawer — side drawer rendering one doc as (safe) Markdown with its
   path, type and ≈ tokens. Escape closes it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Drawer, ErrorState, Markdown, Skeleton } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared";
import { useProjectDocContent } from "@/lib/hooks/project-context";

export function DocPreviewDrawer({
  repoId,
  doc,
  onClose,
}: {
  repoId: string;
  doc: ProjectDoc;
  onClose: () => void;
}) {
  const t = useTranslations("projectContext");
  const tCommon = useTranslations("common");
  const content = useProjectDocContent(repoId, doc.path);
  const type = content.data?.type ?? doc.type;
  const tokens = content.data?.tokens ?? doc.tokens;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <Drawer
      width={640}
      title={<span className="mono">{doc.path}</span>}
      subtitle={t("drawer.subtitle", { type: t(`row.type.${type}`), tokens })}
      onClose={onClose}
    >
      {content.isLoading && (
        <div role="status" aria-label={t("drawer.loading")}>
          <Skeleton height={160} />
        </div>
      )}
      {content.isError && (
        <ErrorState
          title={t("drawer.errorTitle")}
          body={t("drawer.errorBody")}
          retryLabel={tCommon("actions.retry")}
          onRetry={() => content.refetch()}
        />
      )}
      {content.data && <Markdown>{content.data.content}</Markdown>}
    </Drawer>
  );
}
