import {
  PROJECT_CONTEXT_LIMITS,
  type AgentContext,
  type ProjectContextEntry,
  type ProjectDocContent,
  type ProjectDocList,
  type ProjectDocUsage,
  type SkillContext,
} from '@devdigest/shared';
import type { RepoRow } from '../../db/rows.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { LIST_READ_CONCURRENCY, READ_REASON, TOKEN_CACHE_MAX_ENTRIES } from './constants.js';
import { isCloned, listDocs, readDoc, type ListedDoc } from './discovery.js';
import {
  applyBudgets,
  compileGlobs,
  docTypeFor,
  groupInherited,
  groupUsage,
  mergeRequested,
  validateDocPath,
} from './helpers.js';
import type {
  AssembledContext,
  ProjectContextDeps,
  ProjectContextResolver,
} from './types.js';

/**
 * Project context (SPEC-01): Markdown docs of a repo's clone attached to agents
 * and skills. Lists and reads docs, stores the attachments, and assembles the
 * documents injected into a review run. It never calls an LLM (AC-072).
 */
export class ProjectContextService implements ProjectContextResolver {
  private readonly matchers: RegExp[];
  /** Token counts of full documents, keyed by absolute path + mtime + size. */
  private readonly tokenCache = new Map<string, number>();

  constructor(private readonly deps: ProjectContextDeps) {
    this.matchers = compileGlobs(deps.globs);
  }

  // ---- repo docs (C-01, C-02) ------------------------------------------------

  async list(workspaceId: string, repoId: string): Promise<ProjectDocList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const globs = this.deps.globs;
    const root = this.cloneRoot(repo);
    if (!root || !(await isCloned(repo.clonePath, root))) {
      return { docs: [], globs, truncated: false, reason: 'not_cloned' };
    }
    const { docs, truncated } = await listDocs(root, this.matchers, PROJECT_CONTEXT_LIMITS.maxListed);
    const tokens = await this.countListed(root, docs);
    return {
      docs: docs.map((d, i) => ({ path: d.path, type: docTypeFor(d.path), tokens: tokens[i] ?? 0 })),
      globs,
      truncated,
    };
  }

  async content(workspaceId: string, repoId: string, path: string): Promise<ProjectDocContent> {
    const repo = await this.requireRepo(workspaceId, repoId);
    this.assertValidPath(path); // before any filesystem access (AC-010)
    const root = this.cloneRoot(repo);
    if (!root || !(await isCloned(repo.clonePath, root))) {
      throw new NotFoundError('Repository is not cloned');
    }
    const read = await readDoc(root, path);
    if (!read.ok) throw new NotFoundError('Document not found');
    return {
      path,
      type: docTypeFor(path),
      tokens: this.deps.tokenizer.count(read.content),
      content: read.content,
    };
  }

  /** Who uses each attached path, across the workspace (C-08). */
  async usage(workspaceId: string): Promise<ProjectDocUsage[]> {
    return groupUsage(await this.deps.repo.usage(workspaceId));
  }

  // ---- attachments (C-03, C-04) ----------------------------------------------

  async getAgentContext(workspaceId: string, agentId: string): Promise<AgentContext> {
    await this.requireAgent(workspaceId, agentId);
    return this.agentContext(agentId);
  }

  async setAgentContext(workspaceId: string, agentId: string, paths: string[]): Promise<AgentContext> {
    await this.requireAgent(workspaceId, agentId);
    this.assertValidPaths(paths);
    await this.deps.repo.replaceAgentPaths(agentId, paths);
    return this.agentContext(agentId);
  }

  async getSkillContext(workspaceId: string, skillId: string): Promise<SkillContext> {
    await this.requireSkill(workspaceId, skillId);
    return { paths: await this.deps.repo.skillPaths(skillId) };
  }

  async setSkillContext(workspaceId: string, skillId: string, paths: string[]): Promise<SkillContext> {
    await this.requireSkill(workspaceId, skillId);
    this.assertValidPaths(paths);
    await this.deps.repo.replaceSkillPaths(skillId, paths);
    return { paths: await this.deps.repo.skillPaths(skillId) };
  }

  // ---- run assembly ------------------------------------------------------------

  async assembleForRun(input: {
    workspaceId: string;
    agentId: string;
    repo: RepoRow;
  }): Promise<AssembledContext> {
    const { workspaceId, agentId, repo } = input;
    if (repo.workspaceId !== workspaceId) throw new NotFoundError('Repository not found');

    const [agentPaths, inherited] = await Promise.all([
      this.deps.repo.agentPaths(agentId),
      this.deps.repo.inheritedForAgent(agentId),
    ]);
    const requested = mergeRequested(agentPaths, inherited);
    if (requested.length === 0) return { docs: [], entries: [], tokens: 0 };

    const root = this.cloneRoot(repo);
    const cloned = root !== null && (await isCloned(repo.clonePath, root));

    // First pass: read every requested path; failures are recorded, not thrown.
    type Outcome =
      | { path: string; content: string }
      | { path: string; status: 'missing' | 'unreadable'; reason: string };
    const outcomes: Outcome[] = [];
    for (const req of requested) {
      if (!cloned || root === null) {
        outcomes.push({ path: req.path, status: 'unreadable', reason: READ_REASON.notCloned });
        continue;
      }
      const check = validateDocPath(req.path, this.matchers);
      if (!check.ok) {
        outcomes.push({ path: req.path, status: 'unreadable', reason: READ_REASON.invalidPath });
        continue;
      }
      const read = await readDoc(root, req.path);
      outcomes.push(
        read.ok
          ? { path: req.path, content: read.content }
          : { path: req.path, status: read.status, reason: read.reason },
      );
    }

    // Second pass: budgets over the readable ones, in order.
    const readable = outcomes.filter((o): o is { path: string; content: string } => 'content' in o);
    const budget = applyBudgets(readable, this.deps.tokenizer);
    const budgetByPath = new Map(budget.results.map((r) => [r.path, r]));

    const entries: ProjectContextEntry[] = [];
    const docs: { path: string; content: string }[] = [];
    requested.forEach((req, i) => {
      const outcome = outcomes[i] as Outcome;
      if ('content' in outcome) {
        const r = budgetByPath.get(req.path);
        if (!r) return;
        entries.push({ path: req.path, sources: req.sources, tokens: r.tokens, status: r.status });
        if (r.content !== undefined) docs.push({ path: req.path, content: r.content });
      } else {
        entries.push({
          path: req.path,
          sources: req.sources,
          tokens: 0,
          status: outcome.status,
          reason: outcome.reason,
        });
      }
    });
    return { docs, entries, tokens: budget.totalTokens };
  }

  // ---- internals ---------------------------------------------------------------

  private async agentContext(agentId: string): Promise<AgentContext> {
    const [paths, inherited] = await Promise.all([
      this.deps.repo.agentPaths(agentId),
      this.deps.repo.inheritedForAgent(agentId),
    ]);
    return { paths, inherited: groupInherited(inherited) };
  }

  /** `getRepo` is unscoped, so the workspace is checked here. */
  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoRow> {
    const repo = await this.deps.repoReads.getRepo(repoId);
    if (!repo || repo.workspaceId !== workspaceId) throw new NotFoundError('Repository not found');
    return repo;
  }

  private async requireAgent(workspaceId: string, agentId: string): Promise<void> {
    if (!(await this.deps.repo.agentInWorkspace(workspaceId, agentId))) {
      throw new NotFoundError('Agent not found');
    }
  }

  private async requireSkill(workspaceId: string, skillId: string): Promise<void> {
    if (!(await this.deps.repo.skillInWorkspace(workspaceId, skillId))) {
      throw new NotFoundError('Skill not found');
    }
  }

  /** Clone directory, or `null` when owner/name cannot form a safe path. */
  private cloneRoot(repo: RepoRow): string | null {
    try {
      return this.deps.clonePathFor({ owner: repo.owner, name: repo.name });
    } catch {
      return null;
    }
  }

  private assertValidPath(path: string): void {
    const check = validateDocPath(path, this.matchers);
    if (!check.ok) {
      throw new AppError('invalid_project_doc_path', `Invalid project document path (${check.reason})`, 400, {
        path,
        reason: check.reason,
      });
    }
  }

  /** All-or-nothing validation of a save request, before anything is written (AC-040). */
  private assertValidPaths(paths: string[]): void {
    if (paths.length > PROJECT_CONTEXT_LIMITS.maxPaths) {
      throw new AppError(
        'too_many_project_docs',
        `At most ${PROJECT_CONTEXT_LIMITS.maxPaths} paths may be attached`,
        400,
      );
    }
    if (new Set(paths).size !== paths.length) {
      throw new AppError('duplicate_project_doc_path', 'Duplicate path in the list', 400);
    }
    for (const p of paths) this.assertValidPath(p);
  }

  /** Token counts of whole files, cached by path + mtime + size so re-listing is cheap. */
  private async countListed(root: string, docs: ListedDoc[]): Promise<number[]> {
    const out: number[] = new Array<number>(docs.length).fill(0);
    for (let start = 0; start < docs.length; start += LIST_READ_CONCURRENCY) {
      const batch = docs.slice(start, start + LIST_READ_CONCURRENCY);
      const counts = await Promise.all(batch.map((d) => this.countDoc(root, d)));
      counts.forEach((c, i) => {
        out[start + i] = c;
      });
    }
    return out;
  }

  private async countDoc(root: string, doc: ListedDoc): Promise<number> {
    const key = `${root}/${doc.path}|${doc.mtimeMs}|${doc.size}`;
    const cached = this.tokenCache.get(key);
    if (cached !== undefined) return cached;
    const read = await readDoc(root, doc.path);
    const tokens = read.ok ? this.deps.tokenizer.count(read.content) : 0;
    if (this.tokenCache.size >= TOKEN_CACHE_MAX_ENTRIES) this.tokenCache.clear();
    this.tokenCache.set(key, tokens);
    return tokens;
  }
}
