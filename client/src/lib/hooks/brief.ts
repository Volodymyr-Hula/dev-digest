/* hooks/brief.ts — React Query hooks for a PR's brief: read the stored copy
   (never calls the LLM) and generate / refresh it (POST, no body). Mutation
   errors are toasted by the global MutationCache.onError — no local toast. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrBriefResponse } from "@devdigest/shared";

const key = (prId: string | null | undefined) => ["pr-brief", prId] as const;

export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: key(prId),
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
  });
}

export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    // The POST answers with the stored brief: show it without a refetch.
    onSuccess: (data) => qc.setQueryData(key(prId), data),
  });
}
