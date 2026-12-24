/* hooks/multi-agent.ts — React Query hooks for Multi-Agent Review: estimates, start, results.
   The results page follows a run by polling, not by one event stream per agent. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  AgentRunEstimate,
  LatestMultiAgentRun,
  MultiAgentRun,
  ReviewRunResponse,
} from "@devdigest/shared";

/** A new status or result must show within 3 s of being stored. */
const POLL_MS = 2000;

export function useAgentRunEstimates() {
  return useQuery({
    queryKey: ["agent-run-estimates"],
    queryFn: () => api.get<AgentRunEstimate[]>("/agents/run-estimates"),
  });
}

export function useLatestMultiAgentRun(prId: string | null | undefined) {
  return useQuery({
    queryKey: ["multi-agent-latest", prId],
    queryFn: () => api.get<LatestMultiAgentRun>(`/pulls/${prId}/multi-agent`),
    enabled: !!prId,
  });
}

/** One multi-agent run; polls while any agent run is queued or running. */
export function useMultiAgentRun(id: string | null | undefined) {
  return useQuery({
    queryKey: ["multi-agent-run", id],
    queryFn: () => api.get<MultiAgentRun>(`/multi-agent-runs/${id}`),
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data?.columns.some((c) => c.status === "queued" || c.status === "running")
        ? POLL_MS
        : false,
  });
}

export interface StartMultiAgentRunInput {
  prId: string;
  agentIds: string[];
}

export function useStartMultiAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ prId, agentIds }: StartMultiAgentRunInput) =>
      api.post<ReviewRunResponse>(`/pulls/${prId}/review`, { agentIds }),
    onSuccess: (_d, { prId }) => {
      qc.invalidateQueries({ queryKey: ["pr-active-runs", prId] });
      qc.invalidateQueries({ queryKey: ["pr-runs", prId] });
      qc.invalidateQueries({ queryKey: ["multi-agent-latest", prId] });
    },
  });
}
