"use client";

import React from "react";
import type { EvalRunRecord } from "@devdigest/shared";

/**
 * Calls `refetch` when the running set run starts, finishes or finishes another execution, so
 * what the caller shows (last results, run detail) follows the run. The key only moves when the polled dashboard
 * shows new progress, so this is at most one extra request per dashboard poll.
 */
export function useRefetchOnRunProgress(running: EvalRunRecord | null | undefined, refetch: () => unknown) {
  const key = running ? `${running.id}:${running.executions_done}` : "idle";
  const last = React.useRef(key);
  React.useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    refetch();
  }, [key, refetch]);
}
