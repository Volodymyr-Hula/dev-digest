/* DocPreviewDrawer — side drawer rendering one doc as (safe) Markdown with its
   path, type and ≈ tokens. Escape closes it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Drawer } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared";
import { useProjectDocContent } from "@/lib/hooks/project-context";
import { DocContent } from "../DocContent";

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
      <DocContent repoId={repoId} path={doc.path} />
    </Drawer>
  );
}
