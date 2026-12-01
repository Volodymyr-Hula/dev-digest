import type { GitHubClient } from '@devdigest/shared';
import type { PullRow, RepoRow } from '../../db/rows.js';
import type { RepoIntel } from '../repo-intel/types.js';

/** A file changed by the PR; `PrFileRow` satisfies it structurally. */
export interface BlastFile {
  path: string;
}

/**
 * The reads the blast-radius service needs: the PR, its repo and its files.
 * Declared here so the service depends on a narrow port; `ReviewRepository` satisfies it
 * structurally (wired through `container.reviewRepo`).
 */
export interface BlastReads {
  getPull(workspaceId: string, prId: string): Promise<PullRow | undefined>;
  getRepo(repoId: string): Promise<RepoRow | undefined>;
  getPrFiles(prId: string): Promise<BlastFile[]>;
}

/** Pino-compatible sink (`(obj, msg)`); blast lines carry ids and counts only, never PR text. */
export type BlastLogger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
};

export interface BlastDeps {
  reads: BlastReads;
  repoIntel: RepoIntel;
  /** Lazy: throws `ConfigError` when no GitHub token is configured. */
  github: () => Promise<GitHubClient>;
  /** Millisecond clock (tests inject one for the TTL cache). */
  now?: () => number;
}
