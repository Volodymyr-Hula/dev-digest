/* DocList — the rows of the picker; knows each row's position among the
   attached paths so DocRow can enable Move up / Move down. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { DocRow, type DocRowActions, type DocRowNote } from "../DocRow";
import type { DocRowData } from "../../helpers";
import { s } from "../../styles";

export function DocList({
  rows,
  attached,
  notes,
  dragPath,
  actions,
}: {
  rows: DocRowData[];
  attached: string[];
  notes?: Record<string, DocRowNote>;
  dragPath: string | null;
  actions: DocRowActions;
}) {
  const t = useTranslations("projectContext");
  return (
    <ul style={s.list} aria-label={t("picker.listLabel")}>
      {rows.map((row) => {
        const i = attached.indexOf(row.path);
        return (
          <DocRow
            key={row.path}
            row={row}
            note={notes?.[row.path]}
            canMoveUp={row.attached && i > 0}
            canMoveDown={row.attached && i < attached.length - 1}
            dragging={dragPath === row.path}
            actions={actions}
          />
        );
      })}
    </ul>
  );
}
