/* hooks/blast-radius.ts — React Query hooks for a PR's blast radius (changed
   symbols → callers → endpoints/crons) and the prior PRs touching the same
   files. Read only; neither route calls an LLM. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadius, PriorPrsResponse } from "@devdigest/shared";

/** Query key of a PR's blast radius; also used to invalidate it after a resync. */
export const blastRadiusKey = (prId: string | null | undefined) => ["pull-blast", prId] as const;

/** Query key of a PR's prior PRs. */
export const priorPrsKey = (prId: string | null | undefined) => ["pull-prior-prs", prId] as const;

/** GET /pulls/:id/blast → BlastRadius (degraded states are a 200 with `degraded`/`reason`). */
export function useBlastRadius(prId: string | null | undefined) {
  return useQuery({
    queryKey: blastRadiusKey(prId),
    queryFn: () => api.get<BlastRadius>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}

/** GET /pulls/:id/prior-prs → PriorPrsResponse (GitHub failures are a degraded 200). */
export function usePriorPrs(prId: string | null | undefined) {
  return useQuery({
    queryKey: priorPrsKey(prId),
    queryFn: () => api.get<PriorPrsResponse>(`/pulls/${prId}/prior-prs`),
    enabled: !!prId,
  });
}
