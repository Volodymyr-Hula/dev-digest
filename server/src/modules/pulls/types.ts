import type { PrCommitRow, PrFileRow, PullRow, RepoRow } from '../../db/rows.js';

export type { PrCommitRow, PrFileRow };

/** The PR reads owned by the reviews domain; `ReviewRepository` satisfies it structurally. */
export interface PullReads {
  getPull(workspaceId: string, prId: string): Promise<PullRow | undefined>;
  getRepo(repoId: string): Promise<RepoRow | undefined>;
  getPrFiles(prId: string): Promise<PrFileRow[]>;
}
