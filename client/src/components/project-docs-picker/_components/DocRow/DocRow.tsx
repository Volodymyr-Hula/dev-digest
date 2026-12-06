/* DocRow — one project document: checkbox, path, type badge, ≈ tokens,
   Preview, and (attached rows) a drag handle plus Move up / Move down. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, Icon } from "@devdigest/ui";
import { DRAG_MIME, PATH_MAX_CHARS } from "../../constants";
import { middleTruncate, type DocRowData } from "../../helpers";
import { s } from "./styles";

export type DocRowNote = "truncated" | "skipped";

export interface DocRowActions {
  toggle: (path: string, on: boolean) => void;
  move: (path: string, delta: number) => void;
  preview: (row: DocRowData) => void;
  dragStart: (path: string) => void;
  dragEnd: () => void;
  /** `transferred` is the path read from the drag payload, if any. */
  drop: (targetPath: string, transferred: string | undefined) => void;
}

export function DocRow({
  row,
  note,
  canMoveUp,
  canMoveDown,
  dragging,
  actions,
}: {
  row: DocRowData;
  note?: DocRowNote;
  canMoveUp: boolean;
  canMoveDown: boolean;
  dragging: boolean;
  actions: DocRowActions;
}) {
  const t = useTranslations("projectContext");
  const canPreview = row.type !== null;

  const onDragStart = (e: React.DragEvent<HTMLSpanElement>) => {
    e.dataTransfer?.setData(DRAG_MIME, row.path);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    const li = e.currentTarget.closest("li");
    if (li) e.dataTransfer?.setDragImage?.(li, 0, 0);
    actions.dragStart(row.path);
  };

  return (
    <li
      style={s.row(row.attached, dragging)}
      onDragOver={row.attached ? (e) => e.preventDefault() : undefined}
      onDrop={
        row.attached
          ? (e) => {
              e.preventDefault();
              actions.drop(row.path, e.dataTransfer?.getData(DRAG_MIME) || undefined);
            }
          : undefined
      }
    >
      {row.attached ? (
        <span
          draggable
          aria-hidden="true"
          title={t("row.dragHandle", { path: row.path })}
          style={s.handle}
          onDragStart={onDragStart}
          onDragEnd={actions.dragEnd}
        >
          <Icon.Menu size={14} />
        </span>
      ) : (
        <span style={s.handleSpace} />
      )}
      <Checkbox
        checked={row.attached}
        onChange={(on) => actions.toggle(row.path, on)}
        label={<span style={s.srOnly}>{t("row.attach", { path: row.path })}</span>}
      />
      <span className="mono" style={s.path} title={row.path}>
        {middleTruncate(row.path, PATH_MAX_CHARS)}
      </span>
      {row.missing && (
        <span title={t("row.notFoundHint")}>
          <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
            {t("row.notFound")}
          </Badge>
        </span>
      )}
      {note && (
        <Badge color="var(--warn)" bg="var(--warn-bg)">
          {note === "truncated" ? t("row.noteTruncated") : t("row.noteSkipped")}
        </Badge>
      )}
      {row.type && <Badge color="var(--accent)">{t(`row.type.${row.type}`)}</Badge>}
      {row.tokens != null && (
        <span className="tnum" style={s.tokens}>
          {t("row.tokens", { count: row.tokens })}
        </span>
      )}
      {row.attached && (
        <>
          <button
            type="button"
            style={s.moveBtn(!canMoveUp)}
            disabled={!canMoveUp}
            aria-label={t("row.moveUp", { path: row.path })}
            title={t("row.moveUp", { path: row.path })}
            onClick={() => actions.move(row.path, -1)}
          >
            <Icon.ArrowUp size={13} />
          </button>
          <button
            type="button"
            style={s.moveBtn(!canMoveDown)}
            disabled={!canMoveDown}
            aria-label={t("row.moveDown", { path: row.path })}
            title={t("row.moveDown", { path: row.path })}
            onClick={() => actions.move(row.path, 1)}
          >
            <Icon.ArrowDown size={13} />
          </button>
        </>
      )}
      {canPreview && (
        <Button
          kind="ghost"
          size="sm"
          icon="Eye"
          aria-label={t("row.previewLabel", { path: row.path })}
          onClick={() => actions.preview(row)}
        >
          {t("row.preview")}
        </Button>
      )}
    </li>
  );
}
