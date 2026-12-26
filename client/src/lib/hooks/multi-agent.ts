/* hooks/multi-agent.ts — React Query hooks for Multi-Agent Review: estimates, start, results.
   The results page follows a run by polling, not by one event stream per agent. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { invalidateRunResults } from "./reviews";
import type {
  AgentColumn,
  AgentRunEstimate,
  LatestMultiAgentRun,
  MultiAgentRun,
  ReviewRunResponse,
} from "@devdigest/shared";

/** A new status or result must show within 3 s of being stored. */
const POLL_MS = 2000;

const isUnfinished = (c: AgentColumn) => c.status === "queued" || c.status === "running";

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

/** One multi-agent run; polls while any agent run is queued or running. Each agent run that
   finishes (or is already finished on load) also refreshes the PR page's cached results. */
export function useMultiAgentRun(id: string | null | undefined) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["multi-agent-run", id],
    queryFn: () => api.get<MultiAgentRun>(`/multi-agent-runs/${id}`),
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data?.columns.some(isUnfinished) ? POLL_MS : false,
  });

  const prId = query.data?.pr_id;
  const finished = query.data?.columns.filter((c) => !isUnfinished(c)).length ?? 0;
  React.useEffect(() => {
    if (prId && finished > 0) invalidateRunResults(qc, prId);
  }, [qc, id, prId, finished]);

  return query;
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
      // Results too: the run may finish while no page is watching it.
      invalidateRunResults(qc, prId);
      qc.invalidateQueries({ queryKey: ["multi-agent-latest", prId] });
    },
  });
}
