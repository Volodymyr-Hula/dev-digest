import { z } from 'zod';

/**
 * Project context (SPEC-01): repo Markdown documents attached to agents and
 * skills and injected into the review prompt as untrusted input.
 */

/** Limits shared by server, client estimate and docs (NFR-02). */
export const PROJECT_CONTEXT_LIMITS = {
  perDocTokens: 8000,
  totalTokens: 20000,
  maxPaths: 50,
  maxListed: 1000,
} as const;

export const ProjectDocType = z.enum(['specs', 'docs', 'insights', 'other']);
export type ProjectDocType = z.infer<typeof ProjectDocType>;

/** A repo-relative path. Structural checks (glob, `..`, …) happen in the service. */
export const ProjectDocPath = z.string().min(1).max(1024);

export const ProjectDoc = z.object({
  path: z.string(),
  type: ProjectDocType,
  tokens: z.number().int().nonnegative(),
});
export type ProjectDoc = z.infer<typeof ProjectDoc>;

/** C-01 — `GET /repos/:id/project-docs`. */
export const ProjectDocList = z.object({
  docs: z.array(ProjectDoc),
  globs: z.array(z.string()),
  truncated: z.boolean(),
  reason: z.literal('not_cloned').optional(),
});
export type ProjectDocList = z.infer<typeof ProjectDocList>;

/** C-02 — `GET /repos/:id/project-docs/content?path=`. */
export const ProjectDocContent = ProjectDoc.extend({ content: z.string() });
export type ProjectDocContent = z.infer<typeof ProjectDocContent>;

export const ProjectDocContentQuery = z.object({ path: ProjectDocPath });
export type ProjectDocContentQuery = z.infer<typeof ProjectDocContentQuery>;

/** C-03 / C-04 — PUT body: the whole ordered list. */
export const ContextPathsBody = z.object({
  paths: z
    .array(ProjectDocPath)
    .max(PROJECT_CONTEXT_LIMITS.maxPaths)
    .refine((p) => new Set(p).size === p.length, 'duplicate path'),
});
export type ContextPathsBody = z.infer<typeof ContextPathsBody>;

export const InheritedDoc = z.object({
  path: z.string(),
  skills: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type InheritedDoc = z.infer<typeof InheritedDoc>;

/** C-03 — `GET|PUT /agents/:id/context`. */
export const AgentContext = z.object({
  paths: z.array(z.string()),
  inherited: z.array(InheritedDoc),
});
export type AgentContext = z.infer<typeof AgentContext>;

/** C-04 — `GET|PUT /skills/:id/context`. */
export const SkillContext = z.object({ paths: z.array(z.string()) });
export type SkillContext = z.infer<typeof SkillContext>;

export const ProjectDocUser = z.object({ id: z.string(), name: z.string() });
export type ProjectDocUser = z.infer<typeof ProjectDocUser>;

/** C-08 — `GET /project-docs/usage`: who uses each attached path (paths are shared across repos). */
export const ProjectDocUsage = z.object({
  path: z.string(),
  /** Agents whose runs request the doc: attached directly or through an enabled linked skill. */
  agents: z.array(ProjectDocUser),
  /** Skills the doc is attached to. */
  skills: z.array(ProjectDocUser),
});
export type ProjectDocUsage = z.infer<typeof ProjectDocUsage>;
