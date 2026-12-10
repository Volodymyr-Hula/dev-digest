/* hooks/onboarding.ts — React Query hooks for the per-repo onboarding tour: the
   tour + generation state (polled while a generation job is queued/running) and
   starting a generation. Contract: GET /repos/:id/onboarding, POST …/generate. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import type { OnboardingGenerateResponse, OnboardingResponse } from "@devdigest/shared";

/** How often the tour is refetched while a generation is queued/running. */
export const ONBOARDING_POLL_MS = 2000;

const key = (repoId: string) => ["onboarding", repoId] as const;

export function isOnboardingGenerationActive(data: OnboardingResponse | undefined): boolean {
  return data?.generation?.status === "queued" || data?.generation?.status === "running";
}

export function useOnboarding(repoId: string) {
  return useQuery({
    queryKey: key(repoId),
    queryFn: () => api.get<OnboardingResponse>(`/repos/${repoId}/onboarding`),
    enabled: !!repoId,
    // An unknown repo (404) is a final answer: show "not found" at once.
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 1,
    refetchInterval: (q) => (isOnboardingGenerationActive(q.state.data) ? ONBOARDING_POLL_MS : false),
  });
}

export function useGenerateOnboarding(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<OnboardingGenerateResponse>(`/repos/${repoId}/onboarding/generate`),
    // onSettled, not onSuccess: a 409 `generation_active` means a job is already
    // running, and the refetch is what starts the polling.
    onSettled: () => qc.invalidateQueries({ queryKey: key(repoId) }),
  });
}
