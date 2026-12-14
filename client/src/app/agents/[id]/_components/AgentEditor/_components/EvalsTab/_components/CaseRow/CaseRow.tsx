/* CaseRow — one eval case: name, expectation, draft/active badge, last result and its actions.
   Run and delete are its own mutations, so a pending run only disables this row's button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { EvalCaseSummary } from "@devdigest/shared";
import { useDeleteEvalCase, useRunEvalCase } from "@/lib/hooks/evals";
import { RESULT_TONES, describeExpectation } from "./helpers";
import { s } from "./styles";

export function CaseRow({ item, onEdit }: { item: EvalCaseSummary; onEdit: (caseId: string) => void }) {
  const t = useTranslations("eval");
  const run = useRunEvalCase();
  const del = useDeleteEvalCase();
  const expectation = describeExpectation(item.expected_output);
  const last = item.last_result;
  const tone = last ? RESULT_TONES[last.status] : null;
  const ResultIcon = tone ? Icon[tone.icon] : Icon.Dot;

  const remove = () => {
    if (window.confirm(t("evalsTab.deleteConfirm.text", { name: item.name }))) del.mutate(item.id);
  };

  return (
    <div style={s.row}>
      <div style={s.main}>
        <span className="mono" style={s.name}>
          {item.name}
        </span>
        <span style={s.expectation}>{t(`evalsTab.expectation.${expectation.key}`, expectation.values)}</span>
      </div>
      <Badge color={item.status === "active" ? "var(--ok)" : "var(--text-muted)"} bg={item.status === "active" ? "var(--ok-bg)" : undefined}>
        {t(`evalsTab.status.${item.status}`)}
      </Badge>
      <div style={s.main}>
        <span style={s.result(tone?.color ?? "var(--text-muted)")}>
          <ResultIcon size={14} aria-hidden="true" />
          {last ? t(`caseEditor.lastResult.status.${last.status}`) : t("evalsTab.neverRun")}
        </span>
        {last?.stale && <span style={s.stale}>{t("evalsTab.editedSinceLastRun")}</span>}
      </div>
      <div style={s.actions}>
        <Button
          kind="ghost"
          size="sm"
          icon="Play"
          loading={run.isPending}
          disabled={run.isPending}
          title={run.isPending ? t("evalsTab.runningCase") : t("evalsTab.runCase")}
          aria-label={t("evalsTab.runCaseLabel", { name: item.name })}
          onClick={() => run.mutate(item.id)}
        />
        <Button
          kind="ghost"
          size="sm"
          icon="Edit"
          title={t("evalsTab.edit")}
          aria-label={t("evalsTab.editLabel", { name: item.name })}
          onClick={() => onEdit(item.id)}
        />
        <Button
          kind="ghost"
          size="sm"
          icon="Trash"
          disabled={del.isPending}
          title={t("evalsTab.delete")}
          aria-label={t("evalsTab.deleteLabel", { name: item.name })}
          onClick={remove}
        />
      </div>
    </div>
  );
}
