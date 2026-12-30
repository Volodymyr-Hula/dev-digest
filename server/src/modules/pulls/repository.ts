import { eq } from 'drizzle-orm';
import type { PrDetail } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/** Data access of the PR detail import. Plain PR reads live in `ReviewRepository`. */
export class PullsRepository {
  constructor(private readonly db: Db) {}

  getCommits(prId: string): Promise<(typeof t.prCommits.$inferSelect)[]> {
    return this.db.select().from(t.prCommits).where(eq(t.prCommits.prId, prId));
  }

  /**
   * Replace the PR's stored files and commits with GitHub's, all or nothing. Several imports of
   * one PR may run at once: the UPDATE comes first because it locks the PR row, so the others
   * wait and each replaces a complete set instead of adding a second copy.
   */
  async saveDetail(prId: string, detail: PrDetail): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(t.pullRequests)
        .set({
          body: detail.body ?? null,
          // The files below belong to this head, which may be newer than the last list sync.
          headSha: detail.head_sha,
          // Diff stats aren't on GitHub's PR-list payload — backfill them from
          // the detail fetch so the Pull Requests list shows real size/files.
          additions: detail.additions,
          deletions: detail.deletions,
          filesCount: detail.files_count,
        })
        .where(eq(t.pullRequests.id, prId));

      await tx.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
      if (detail.files.length > 0) {
        await tx.insert(t.prFiles).values(
          detail.files.map((f) => ({
            prId,
            path: f.path,
            additions: f.additions,
            deletions: f.deletions,
            patch: f.patch ?? null,
          })),
        );
      }

      await tx.delete(t.prCommits).where(eq(t.prCommits.prId, prId));
      if (detail.commits.length > 0) {
        await tx.insert(t.prCommits).values(
          detail.commits.map((c) => ({
            prId,
            sha: c.sha,
            message: c.message,
            author: c.author,
            committedAt: c.committed_at ? new Date(c.committed_at) : null,
          })),
        );
      }
    });
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

export type RunCost = { prId: string | null; costUsd: number | null };

export class PullsRepository {
  constructor(private readonly db: Db) {}

  /** Costs of the successful studio runs of these PRs; CI runs are left out (AC-069). */
  async localRunCosts(prIds: string[]): Promise<RunCost[]> {
    return this.db
      .select({ prId: t.agentRuns.prId, costUsd: t.agentRuns.costUsd })
      .from(t.agentRuns)
      .where(
        and(
          inArray(t.agentRuns.prId, prIds),
          eq(t.agentRuns.status, 'done'),
          isNotNull(t.agentRuns.costUsd),
          eq(t.agentRuns.source, 'local'),
        ),
      );
  }
}
