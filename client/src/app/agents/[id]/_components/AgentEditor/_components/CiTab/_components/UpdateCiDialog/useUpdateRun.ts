"use client";

import React from "react";
import type { CiInstallation } from "@devdigest/shared";
import { useExportToCi } from "@/lib/hooks/ci";

export type Outcome =
  | { state: "waiting" }
  | { state: "inProgress" }
  | { state: "succeeded"; prUrl: string | null }
  | { state: "failed"; message: string };

/** Exports the agent again, one repository after another; a failure does not stop the rest. */
export function useUpdateRun(agentId: string) {
  const exportCi = useExportToCi(agentId);
  const [outcomes, setOutcomes] = React.useState<Record<string, Outcome>>({});
  const [phase, setPhase] = React.useState<"idle" | "running" | "done">("idle");

  const run = async (targets: CiInstallation[]) => {
    const set = (id: string, outcome: Outcome) => setOutcomes((all) => ({ ...all, [id]: outcome }));
    setPhase("running");
    for (const target of targets) set(target.id, { state: "waiting" });
    for (const target of targets) {
      set(target.id, { state: "inProgress" });
      try {
        const result = await exportCi.mutateAsync({
          repo: target.repo,
          triggers: target.triggers,
          post_as: target.post_as,
          action: "open_pr",
        });
        set(target.id, { state: "succeeded", prUrl: result.pr_url });
      } catch (e) {
        set(target.id, { state: "failed", message: e instanceof Error ? e.message : String(e) });
      }
    }
    setPhase("done");
  };

  return { outcomes, phase, run };
}
