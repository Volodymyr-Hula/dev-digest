/* EvalCaseAction — "Turn into eval case" / "View eval case" button of an expanded FindingCard.
   Renders nothing without an EvalCaseContext provider; `useTranslations("eval")` runs only in
   the child, so the shared card needs no `eval` messages outside the PR page. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { useEvalCaseActions, type EvalCaseActions } from "@/components/finding-card/EvalCaseContext";
import { s } from "./styles";

export function EvalCaseAction({ f }: { f: FindingRecord }) {
  const actions = useEvalCaseActions();
  if (!actions) return null;
  return <EvalCaseButton f={f} actions={actions} />;
}

function EvalCaseButton({ f, actions }: { f: FindingRecord; actions: EvalCaseActions }) {
  const t = useTranslations("eval");
  const decided = !!f.accepted_at || !!f.dismissed_at;
  // Not from `f.id`: one finding can be on the page twice (panel and diff viewer).
  const hintId = React.useId();
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  // A finding that already has a case always offers it, decided or not.
  const caseId = f.eval_case_id;
  const creating = actions.pendingId === f.id;
  const busy = actions.pendingId !== null;
  const needsDecision = !caseId && !decided;

  // One button for all states: its DOM node survives the conversion, so focus can return to it.
  return (
    <span style={s.wrap} onClick={stop}>
      <Button
        kind="ghost"
        size="sm"
        icon="FlaskConical"
        disabled={!caseId && (!decided || busy)}
        aria-describedby={needsDecision ? hintId : undefined}
        onClick={() => {
          if (caseId) actions.view(caseId);
          else if (!busy) actions.convert(f.id);
        }}
      >
        {caseId ? t("findingCase.view") : creating ? t("findingCase.creating") : t("findingCase.create")}
      </Button>
      {needsDecision && (
        <span id={hintId} style={s.hint}>
          {t("findingCase.disabledHint")}
        </span>
      )}
    </span>
  );
}
