/* DisagreementBlock — "Where agents disagree": the location groups of the run with one verdict
   per agent. A comparison needs at least two agent runs that are done. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Toggle } from "@devdigest/ui";
import type { AgentColumn, Conflict } from "@devdigest/shared";
import { ConflictGroup } from "./_components/ConflictGroup";
import { s } from "./styles";

export function DisagreementBlock({
  columns,
  conflicts,
  onOpenFinding,
}: {
  columns: AgentColumn[];
  conflicts: Conflict[];
  onOpenFinding: (runId: string, findingId: string) => void;
}) {
  const t = useTranslations("runs");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const comparable = columns.filter((c) => c.status === "done").length >= 2;
  const groups = onlyConflicts ? conflicts.filter((g) => g.is_conflict) : conflicts;

  return (
    <section aria-label={t("conflicts.title")} style={s.root}>
      <div style={s.head}>
        <h2 style={s.title}>
          <Icon.Activity size={14} />
          {t("conflicts.title")}
        </h2>
        {comparable && (
          <div style={s.filter}>
            <span>{t("conflicts.onlyConflicts")}</span>
            <Toggle
              on={onlyConflicts}
              onChange={setOnlyConflicts}
              size={14}
              label={t("conflicts.onlyConflicts")}
            />
          </div>
        )}
      </div>

      {!comparable && <p style={s.note}>{t("conflicts.needTwo")}</p>}
      {comparable && groups.length === 0 && (
        <p style={s.note}>
          {conflicts.length === 0 ? t("conflicts.noGroups") : t("conflicts.empty")}
        </p>
      )}
      {comparable &&
        groups.map((group) => (
          <ConflictGroup
            key={`${group.file}:${group.start_line}-${group.end_line}`}
            group={group}
            columns={columns}
            onOpenFinding={onOpenFinding}
          />
        ))}
    </section>
  );
}
