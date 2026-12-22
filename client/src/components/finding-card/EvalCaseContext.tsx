/* EvalCaseContext — lets a FindingCard offer "Turn into eval case" without owning the data
   layer. The PR page provides it (FindingEvalCases); outside a provider the action is absent,
   so cards rendered elsewhere (and their tests) need no QueryClient. */
"use client";

import React from "react";

export interface EvalCaseActions {
  /** Creates (or fetches) the eval case of a decided finding. */
  convert: (findingId: string) => void;
  /** Opens an existing eval case. */
  view: (caseId: string) => void;
  /** Id of the finding whose case is being created, if any. */
  pendingId: string | null;
}

export const EvalCaseContext = React.createContext<EvalCaseActions | null>(null);

export function useEvalCaseActions(): EvalCaseActions | null {
  return React.useContext(EvalCaseContext);
}
