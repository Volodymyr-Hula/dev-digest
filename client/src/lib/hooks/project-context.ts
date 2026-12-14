/* hooks/project-context.ts — React Query hooks for project context (SPEC-01):
   repo Markdown docs, and the ordered doc paths attached to agents and skills. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { AgentContext, ProjectDocContent, ProjectDocList, ProjectDocUsage, SkillContext } from "@devdigest/shared";

/** Markdown docs found in a repo's default-branch clone (C-01). */
export function useProjectDocs(repoId: string | null | undefined) {
  return useQuery({
    queryKey: ["project-docs", repoId],
    queryFn: () => api.get<ProjectDocList>(`/repos/${repoId}/project-docs`),
    enabled: !!repoId,
  });
}

/** One document's raw Markdown (C-02) — fetched only when a preview is open. */
export function useProjectDocContent(repoId: string | null | undefined, path: string | null | undefined) {
  return useQuery({
    queryKey: ["project-doc", repoId, path],
    queryFn: () =>
      api.get<ProjectDocContent>(`/repos/${repoId}/project-docs/content?path=${encodeURIComponent(path ?? "")}`),
    enabled: !!repoId && !!path,
  });
}

/** Which agents and skills use each attached path (C-08). Always refetched on mount: linking,
 *  enabling or renaming an agent or skill elsewhere changes it. */
export function useProjectDocUsage() {
  return useQuery({
    queryKey: ["project-docs-usage"],
    queryFn: () => api.get<ProjectDocUsage[]>("/project-docs/usage"),
    staleTime: 0,
  });
}

/**
 * Autosave of a whole ordered path list: the cache is updated before the
 * request (optimistic), restored from a snapshot if it fails, and refetched
 * once the last in-flight save settles. Errors are toasted globally
 * (MutationCache.onError), so no local toast.
 */
function useSetContextPaths<T extends { paths: string[] }>(kind: "agent" | "skill", id: string) {
  const qc = useQueryClient();
  const queryKey = [`${kind}-context`, id];
  const mutationKey = [`set-${kind}-context`, id];
  return useMutation<T, Error, string[], { prev: T | undefined }>({
    mutationKey,
    mutationFn: (paths) => api.put<T>(`/${kind}s/${id}/context`, { paths }),
    onMutate: async (paths) => {
      await qc.cancelQueries({ queryKey });
      const prev = qc.getQueryData<T>(queryKey);
      if (prev) qc.setQueryData<T>(queryKey, { ...prev, paths });
      return { prev };
    },
    onError: (_err, _paths, ctx) => {
      if (ctx?.prev) qc.setQueryData<T>(queryKey, ctx.prev);
    },
    onSuccess: (data) => {
      if (qc.isMutating({ mutationKey }) <= 1) qc.setQueryData<T>(queryKey, data);
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey }) > 1) return;
      qc.invalidateQueries({ queryKey });
      // A skill's docs are inherited by every linked agent.
      if (kind === "skill") qc.invalidateQueries({ queryKey: ["agent-context"] });
    },
  });
}

/** An agent's attached paths and the docs it inherits from linked skills (C-03). */
export function useAgentContext(id: string | null | undefined) {
  return useQuery({
    queryKey: ["agent-context", id],
    queryFn: () => api.get<AgentContext>(`/agents/${id}/context`),
    enabled: !!id,
  });
}

/** Replace an agent's attached paths (does not create an agent version). */
export function useSetAgentContext(id: string) {
  return useSetContextPaths<AgentContext>("agent", id);
}

/** A skill's attached paths (C-04). */
export function useSkillContext(id: string | null | undefined) {
  return useQuery({
    queryKey: ["skill-context", id],
    queryFn: () => api.get<SkillContext>(`/skills/${id}/context`),
    enabled: !!id,
  });
}

/** Replace a skill's attached paths (does not create a skill version). */
export function useSetSkillContext(id: string) {
  return useSetContextPaths<SkillContext>("skill", id);
}
