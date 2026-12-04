/* useResyncWatch — after a resync succeeds, poll the repo-intel index state
   until `lastIndexedSha` or `updatedAt` differs from the pre-resync value (the
   resync's completion signal), or RESYNC_WATCH_MAX_MS passes. On a change it
   invalidates the blast query so the panel refetches against the new index.
   With no clone (e2e) the index never advances: polling stops at the cap and
   the degraded badge stays. */
"use client";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { blastRadiusKey, useRepoIntelStatus } from "@/lib/hooks";
import { RESYNC_WATCH_MAX_MS } from "./constants";

interface Baseline {
  lastIndexedSha: string | null;
  updatedAt: string | null;
}

export function useResyncWatch(repoId: string, prId: string) {
  const qc = useQueryClient();
  const [baseline, setBaseline] = React.useState<Baseline | null>(null);
  const watching = baseline !== null;
  const { data: state } = useRepoIntelStatus(repoId, watching);

  /** Snapshot the current index state and start polling; call after the resync succeeded. */
  const begin = () =>
    setBaseline({
      lastIndexedSha: state?.lastIndexedSha ?? null,
      updatedAt: state?.updatedAt ?? null,
    });

  React.useEffect(() => {
    if (!baseline || !state) return;
    if (state.lastIndexedSha !== baseline.lastIndexedSha || state.updatedAt !== baseline.updatedAt) {
      setBaseline(null);
      qc.invalidateQueries({ queryKey: blastRadiusKey(prId) });
    }
  }, [baseline, state, qc, prId]);

  React.useEffect(() => {
    if (!watching) return;
    const timer = setTimeout(() => setBaseline(null), RESYNC_WATCH_MAX_MS);
    return () => clearTimeout(timer);
  }, [watching]);

  return { watching, begin };
}
