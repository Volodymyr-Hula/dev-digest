/* FindingEvalCases — provides the "Turn into eval case" actions to every FindingCard below it
   (Findings tab, diff viewer) and renders the case editor outside the cards when a case is open.
   A new case opens in the editor when it is a draft; an active one just flips the button to
   "View eval case" (the finding refetch brings its `eval_case_id`). Errors toast globally. */
"use client";

import React from "react";
import { EvalCaseContext, type EvalCaseActions } from "@/components/finding-card";
import { CaseEditor } from "@/components/eval-case-editor";
import { useCreateCaseFromFinding } from "@/lib/hooks/evals";

export function FindingEvalCases({ children }: { children: React.ReactNode }) {
  const [openCaseId, setOpenCaseId] = React.useState<string | null>(null);
  const create = useCreateCaseFromFinding();
  // Blocks a second click before the first render with `isPending` has happened.
  const inFlight = React.useRef(false);

  // The clicked button is disabled while converting, so the editor cannot take it as its opener.
  const opener = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    if (openCaseId !== null || !opener.current) return;
    opener.current.focus();
    opener.current = null;
  }, [openCaseId]);

  const convert = (findingId: string) => {
    if (inFlight.current) return;
    const clicked = document.activeElement;
    inFlight.current = true;
    create.mutate(findingId, {
      onSuccess: (data) => {
        if (data.status !== "draft") return;
        opener.current = clicked instanceof HTMLElement ? clicked : null;
        setOpenCaseId(data.id);
      },
      onSettled: () => {
        inFlight.current = false;
      },
    });
  };

  const value: EvalCaseActions = {
    convert,
    view: setOpenCaseId,
    pendingId: create.isPending ? (create.variables ?? null) : null,
  };

  return (
    <EvalCaseContext.Provider value={value}>
      {children}
      {openCaseId && <CaseEditor caseId={openCaseId} onClose={() => setOpenCaseId(null)} />}
    </EvalCaseContext.Provider>
  );
}
