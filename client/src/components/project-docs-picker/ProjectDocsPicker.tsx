/* ProjectDocsPicker — the active repo's Markdown docs as a checklist: attach,
   detach, reorder (drag or Move up/down), filter, preview. Shared by the agent
   and skill Context tabs; it saves nothing itself — every change calls
   `onChange` with the complete ordered path list. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared";
import { useProjectDocs } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { filterRows, movePath, orderRows, pickerView, shiftPath, togglePath } from "./helpers";
import type { DocRowActions, DocRowNote } from "./_components/DocRow";
import { DocList } from "./_components/DocList";
import { DocPreviewDrawer } from "./_components/DocPreviewDrawer";
import { s } from "./styles";

export interface ProjectDocsPickerProps {
  title: string;
  hint: string;
  /** Attached paths, in order. */
  attached: string[];
  /** Called with the complete new ordered list. */
  onChange: (paths: string[]) => void;
  /** Extra per-path hint shown on a row (e.g. "truncated"). */
  notes?: Record<string, DocRowNote>;
}

export function ProjectDocsPicker({ title, hint, attached, onChange, notes }: ProjectDocsPickerProps) {
  const t = useTranslations("projectContext");
  const tCommon = useTranslations("common");
  const { repoId, reposLoaded } = useActiveRepo();
  const docs = useProjectDocs(repoId);
  const [query, setQuery] = React.useState("");
  const [preview, setPreview] = React.useState<ProjectDoc | null>(null);
  const [dragPath, setDragPath] = React.useState<string | null>(null);

  const list = docs.data;
  const view = pickerView({
    repoId,
    reposLoading: !reposLoaded,
    isLoading: docs.isLoading,
    isError: docs.isError,
    list,
  });
  const listKnown = view === "list" || view === "noDocs";
  const rows = orderRows(list?.docs ?? [], attached, listKnown);
  const shown = filterRows(rows, query);
  const attachedRows = rows.filter((r) => r.attached);

  const actions: DocRowActions = {
    toggle: (path, on) => onChange(togglePath(attached, path, on)),
    move: (path, delta) => {
      const next = shiftPath(attached, path, delta);
      if (next !== attached) onChange(next);
    },
    preview: (row) => {
      if (row.type && row.tokens != null) setPreview({ path: row.path, type: row.type, tokens: row.tokens });
    },
    dragStart: setDragPath,
    dragEnd: () => setDragPath(null),
    drop: (target, transferred) => {
      const from = dragPath ?? transferred;
      setDragPath(null);
      if (!from) return;
      const next = movePath(attached, from, target);
      if (next !== attached) onChange(next);
    },
  };

  const attachedBelow =
    attachedRows.length > 0 ? (
      <>
        <div style={s.attachedHeading}>{t("picker.attachedHeading")}</div>
        <DocList rows={attachedRows} attached={attached} notes={notes} dragPath={dragPath} actions={actions} />
      </>
    ) : null;

  return (
    <section style={s.wrap} aria-label={title}>
      <div style={s.header}>
        <h2 style={s.h2}>{title}</h2>
        <Badge color="var(--accent)" mono>
          {listKnown
            ? t("picker.attachedCount", { attached: attached.length, total: list?.docs.length ?? 0 })
            : t("picker.attachedOnly", { attached: attached.length })}
        </Badge>
        <div style={s.filter}>
          <Icon.Search size={13} style={s.filterIcon} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("picker.filterPlaceholder")}
            aria-label={t("picker.filterPlaceholder")}
            style={s.filterInput}
          />
        </div>
      </div>
      <p style={s.hint}>{hint}</p>

      {view === "loading" && (
        <div role="status" aria-label={t("picker.loading")}>
          <Skeleton height={120} />
        </div>
      )}
      {view === "error" && (
        <ErrorState
          title={t("picker.loadErrorTitle")}
          body={t("picker.loadErrorBody")}
          retryLabel={tCommon("actions.retry")}
          onRetry={() => docs.refetch()}
        />
      )}
      {view === "noRepo" && (
        <>
          <EmptyState icon="GitBranch" title={t("picker.noRepo.title")} body={t("picker.noRepo.body")} />
          {attachedBelow}
        </>
      )}
      {view === "notCloned" && (
        <>
          <EmptyState icon="GitBranch" title={t("picker.notCloned.title")} body={t("picker.notCloned.body")} />
          {attachedBelow}
        </>
      )}
      {view === "noDocs" && (
        <>
          <EmptyState
            icon="FileText"
            title={t("picker.noDocs.title")}
            body={t("picker.noDocs.body", { globs: (list?.globs ?? []).join(", ") })}
          />
          {attachedBelow}
        </>
      )}
      {view === "list" && (
        <>
          {list?.truncated && <p style={s.muted}>{t("picker.truncatedList")}</p>}
          {shown.length === 0 ? (
            <p style={s.muted} role="status">
              {t("picker.noMatches", { query })}
            </p>
          ) : (
            <DocList rows={shown} attached={attached} notes={notes} dragPath={dragPath} actions={actions} />
          )}
        </>
      )}

      {preview && repoId && <DocPreviewDrawer repoId={repoId} doc={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}
