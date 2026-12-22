import type { ProjectContextEntry } from '@devdigest/shared';
import type { RepoRow } from '../../db/rows.js';
import type { ProjectContextRepository } from './repository.js';

/** The slice of `Tokenizer` the module needs; the container's tokenizer satisfies it. */
export interface TokenCounter {
  count(text: string): number;
  head(text: string, max: number): string;
}

/** Repo lookup; `ReviewRepository` satisfies it structurally (it is not workspace-scoped). */
export interface RepoReads {
  getRepo(repoId: string): Promise<RepoRow | undefined>;
}

export interface ProjectContextDeps {
  repo: ProjectContextRepository;
  repoReads: RepoReads;
  /** `container.git.clonePathFor`; may throw for an unsafe owner/name. */
  clonePathFor: (repo: { owner: string; name: string }) => string;
  tokenizer: TokenCounter;
  /** `container.config.projectDocGlobs`. */
  globs: string[];
}

/** One document a skill attached, as the repository returns it (ordered by skill name, position). */
export interface InheritedRow {
  skillId: string;
  skillName: string;
  path: string;
  position: number;
}

/** One use of a path: attached to the agent, attached to the skill, or inherited by the agent from it. */
export interface UsageRow {
  path: string;
  kind: 'agent' | 'skill';
  id: string;
  name: string;
}

export interface AssembledContext {
  /** Injected documents in prompt order (`included` and `truncated`). */
  docs: { path: string; content: string }[];
  /** One entry per requested path, in prompt order. */
  entries: ProjectContextEntry[];
  /** Sum of the injected tokens of all entries. */
  tokens: number;
}

/** What the review executor asks for a run's project documents (no LLM call). */
export interface ProjectContextResolver {
  assembleForRun(input: {
    workspaceId: string;
    agentId: string;
    repo: RepoRow;
  }): Promise<AssembledContext>;
}
