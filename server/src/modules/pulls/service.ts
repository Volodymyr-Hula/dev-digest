import type { GitHubClient, PrDetail } from '@devdigest/shared';
import type { PullRow, RepoRow } from '../../db/rows.js';
import { safeDbError } from '../../platform/db-error.js';
import { NotFoundError } from '../../platform/errors.js';
import type { PullsRepository } from './repository.js';
import { storedDetail } from './helpers.js';
import type { PullReads } from './types.js';

export interface PullDetailDeps {
  repo: PullsRepository;
  reads: PullReads;
  /** Lazy: throws ConfigError when no token is configured. */
  github: () => Promise<GitHubClient>;
}

type WarnLogger = { warn: (obj: unknown, msg?: string) => void };

/** Imports one PR's detail (files, commits, body) from GitHub and serves it. */
export class PullDetailService {
  constructor(private readonly deps: PullDetailDeps) {}

  /** Fetch the PR from GitHub and store its files, commits, head, body and size. Throws when it can't. */
  async importFromGitHub(pull: PullRow, repo: RepoRow): Promise<PrDetail> {
    const gh = await this.deps.github();
    const detail = await gh.getPullRequest({ owner: repo.owner, name: repo.name }, pull.number);
    await this.deps.repo.saveDetail(pull.id, detail);
    return { ...detail, id: pull.id };
  }

  /**
   * Local-first: refresh from GitHub when a token is configured; otherwise serve the persisted
   * files/commits/body (seeded or previously imported) so PR detail works offline.
   */
  async getDetail(workspaceId: string, prId: string, logger: WarnLogger): Promise<PrDetail> {
    const pull = await this.deps.reads.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.deps.reads.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    try {
      return await this.importFromGitHub(pull, repo);
    } catch (err) {
      logger.warn(
        { err: safeDbError(err) ?? err },
        'GitHub PR detail refresh skipped (no token / offline); serving persisted detail',
      );
      const [files, commits] = await Promise.all([
        this.deps.reads.getPrFiles(pull.id),
        this.deps.repo.getCommits(pull.id),
      ]);
      return storedDetail(pull, files, commits);
    }
  }
}
