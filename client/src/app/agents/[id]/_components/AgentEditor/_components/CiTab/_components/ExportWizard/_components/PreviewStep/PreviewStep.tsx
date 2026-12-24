"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Icon, Skeleton, Textarea } from "@devdigest/ui";
import type { CiPreview } from "@devdigest/shared";
import { MEMORY_PATH } from "./constants";
import { formatSize } from "./helpers";
import { s } from "./styles";

export function PreviewStep({
  preview,
  error,
  edited,
  problem,
  onEdit,
  onRetry,
}: {
  preview: CiPreview | undefined;
  error: string | null;
  /** The edited workflow text, or null. */
  edited: string | null;
  problem: string | null;
  onEdit: (text: string) => void;
  onRetry: () => void;
}) {
  const t = useTranslations("ci.exportWizard");
  const [selected, setSelected] = React.useState<string | null>(null);

  if (!preview) {
    return error ? (
      <ErrorState title={t("previewErrorTitle")} body={error} retryLabel={t("retry")} onRetry={onRetry} />
    ) : (
      <div style={s.loading}>
        <span role="status">{t("generating")}</span>
        <Skeleton height={260} />
      </div>
    );
  }

  const file =
    preview.files.find((f) => f.path === selected) ?? preview.files.find((f) => f.editable) ?? preview.files[0];

  return (
    <div style={s.wrap}>
      {preview.workflow_differs === true && (
        <div role="alert" style={s.warning}>
          <Icon.AlertTriangle size={15} aria-hidden="true" />
          {t("workflowDiffers")}
        </div>
      )}
      {preview.workflow_differs === null && <div style={s.note}>{t("workflowUnknown")}</div>}

      <div style={s.panes}>
        <div style={s.list}>
          <div style={s.listTitle}>{t("filesToCreate")}</div>
          {preview.files.map((f) => (
            <button
              key={f.path}
              type="button"
              className="mono"
              aria-current={f.path === file?.path ? "true" : undefined}
              style={f.path === file?.path ? s.fileActive : s.file}
              onClick={() => setSelected(f.path)}
            >
              <Icon.FileText size={13} aria-hidden="true" />
              <span style={s.path}>{f.path}</span>
            </button>
          ))}
        </div>

        {file && (
          <div style={s.content}>
            <div style={s.contentHead}>
              <span className="mono" style={s.path}>
                {file.path}
              </span>
              {file.editable && <Badge icon="Edit">{edited !== null ? t("edited") : t("editable")}</Badge>}
            </div>
            {file.path === MEMORY_PATH && <div style={s.fileNote}>{t("memoryNote")}</div>}
            {file.editable ? (
              <div style={s.editor}>
                <Textarea
                  mono
                  rows={16}
                  spellCheck={false}
                  aria-label={t("workflowEditorLabel", { path: file.path })}
                  value={edited ?? file.contents ?? ""}
                  onChange={onEdit}
                  invalid={!!problem}
                />
              </div>
            ) : file.contents === null ? (
              <div style={s.fileNote}>
                <div>{t("fileSize", { size: formatSize(file.size) })}</div>
                <div>{t("fileSizeNote")}</div>
              </div>
            ) : (
              <pre className="mono" style={s.pre}>
                {file.contents}
              </pre>
            )}
          </div>
        )}
      </div>
      {problem && (
        <div role="alert" style={s.problem}>
          {problem}
        </div>
      )}
    </div>
  );
}
