/* hooks/evals.ts — React Query hooks for agent evals: cases, set runs, comparison, dashboards.
   Anything that creates, saves or deletes a case also refreshes the PR findings (`["reviews"]`),
   because a finding carries the id of the case made from it. */
"use client";

import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import type {
  EvalAgentDashboard,
  EvalCase,
  EvalCaseInput,
  EvalCaseResult,
  EvalCaseSummary,
  EvalComparison,
  EvalDashboard,
  EvalRunDetail,
  EvalRunRecord,
} from "@devdigest/shared";

/** The dashboards poll while mounted: a run can be started from another tab. */
const POLL_MS = 4000;

// ---- Queries ----

export function useEvalCases(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-cases", agentId],
    queryFn: () => api.get<EvalCaseSummary[]>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
  });
}

export function useEvalCase(id: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-case", id],
    queryFn: () => api.get<EvalCase>(`/eval-cases/${id}`),
    enabled: !!id,
  });
}

export function useEvalAgentDashboard(agentId: string | null | undefined, days: number) {
  return useQuery({
    queryKey: ["eval-agent-dashboard", agentId, days],
    queryFn: () => api.get<EvalAgentDashboard>(`/agents/${agentId}/eval-dashboard?days=${days}`),
    enabled: !!agentId,
    refetchInterval: POLL_MS,
  });
}

export function useEvalDashboard() {
  return useQuery({
    queryKey: ["eval-dashboard"],
    queryFn: () => api.get<EvalDashboard>("/eval-dashboard"),
    refetchInterval: POLL_MS,
  });
}

export function useEvalRun(id: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-run", id],
    queryFn: () => api.get<EvalRunDetail>(`/eval-runs/${id}`),
    enabled: !!id,
  });
}

export function useEvalCompare(base: string | null | undefined, target: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-compare", base, target],
    queryFn: () =>
      api.get<EvalComparison>(
        `/eval-runs/compare?base=${encodeURIComponent(base ?? "")}&target=${encodeURIComponent(target ?? "")}`,
      ),
    enabled: !!base && !!target,
  });
}

// ---- Invalidation ----

/** Everything that shows case lists, run progress or metrics (agent id unknown → prefix keys). */
function invalidateEvalData(qc: QueryClient, agentId?: string) {
  qc.invalidateQueries({ queryKey: agentId ? ["eval-cases", agentId] : ["eval-cases"] });
  qc.invalidateQueries({ queryKey: agentId ? ["eval-agent-dashboard", agentId] : ["eval-agent-dashboard"] });
  qc.invalidateQueries({ queryKey: ["eval-dashboard"] });
}

/** A finding's `eval_case_id` changes when a case is created, saved or deleted. */
function invalidateFindings(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ["reviews"] });
  qc.invalidateQueries({ queryKey: ["multi-agent-run"] });
}

// ---- Case mutations ----

export function useCreateEvalCase(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EvalCaseInput) => api.post<EvalCase>(`/agents/${agentId}/eval-cases`, input),
    onSuccess: (data) => {
      qc.setQueryData(["eval-case", data.id], data);
      invalidateEvalData(qc, agentId);
      invalidateFindings(qc);
    },
  });
}

export function useUpdateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: EvalCaseInput }) =>
      api.put<EvalCase>(`/eval-cases/${id}`, input),
    onSuccess: (data) => {
      qc.setQueryData(["eval-case", data.id], data);
      invalidateEvalData(qc, data.owner_id);
      invalidateFindings(qc);
    },
  });
}

export function useDeleteEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/eval-cases/${id}`),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: ["eval-case", id] });
      invalidateEvalData(qc);
      invalidateFindings(qc);
    },
  });
}

export function useConfirmEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<EvalCase>(`/eval-cases/${id}/confirm`),
    onSuccess: (data) => {
      qc.setQueryData(["eval-case", data.id], data);
      invalidateEvalData(qc, data.owner_id);
    },
  });
}

/** Runs one case once with the agent's current configuration; the model's answer is the response. */
export function useRunEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<EvalCaseResult>(`/eval-cases/${id}/run`),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["eval-case", data.case_id] });
      qc.invalidateQueries({ queryKey: ["eval-cases"] });
    },
  });
}

/** Turns an accepted or dismissed finding into a case; returns the existing one when there is one. */
export function useCreateCaseFromFinding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (findingId: string) => api.post<EvalCase>(`/findings/${findingId}/eval-case`),
    onSuccess: (data) => {
      qc.setQueryData(["eval-case", data.id], data);
      invalidateEvalData(qc, data.owner_id);
      invalidateFindings(qc);
    },
  });
}

// ---- Run mutations ----

export function useStartEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, trials }: { agentId: string; trials: number }) =>
      api.post<EvalRunRecord>(`/agents/${agentId}/eval-runs`, { trials }),
    onSuccess: (_run, { agentId }) => invalidateEvalData(qc, agentId),
  });
}

export function useCancelEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.post<EvalRunRecord>(`/eval-runs/${runId}/cancel`),
    onSuccess: (run) => {
      qc.invalidateQueries({ queryKey: ["eval-run", run.id] });
      invalidateEvalData(qc, run.agent_id);
    },
  });
}

export interface StartEvalRunsInput {
  agents: { agentId: string; name: string }[];
  trials: number;
}

/** Outcome of one agent in a "Run all agents" start; exactly one of `run` / `error` is set. */
export interface StartEvalRunsResult {
  agentId: string;
  name: string;
  run: EvalRunRecord | null;
  error: string | null;
}

/** Starts one set run per agent. Resolves even when some starts fail, so the global
 *  error toast does not fire once per agent and the caller can name each failure. */
export function useStartEvalRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ agents, trials }: StartEvalRunsInput): Promise<StartEvalRunsResult[]> => {
      const settled = await Promise.allSettled(
        agents.map((a) => api.post<EvalRunRecord>(`/agents/${a.agentId}/eval-runs`, { trials })),
      );
      return settled.map((r, i) => {
        const { agentId, name } = agents[i]!;
        if (r.status === "fulfilled") return { agentId, name, run: r.value, error: null };
        const error = r.reason instanceof ApiError || r.reason instanceof Error ? r.reason.message : String(r.reason);
        return { agentId, name, run: null, error };
      });
    },
    onSettled: () => invalidateEvalData(qc),
  });
}
