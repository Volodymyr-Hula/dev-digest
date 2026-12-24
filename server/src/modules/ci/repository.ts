import { and, asc, desc, eq, gte, inArray, isNull, sql, TransactionRollbackError } from 'drizzle-orm';
import type { CiRunsQuery } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { CiInstallationRow, CiRunRow, RepoRow } from '../../db/rows.js';
import type { MemoryEntry } from './bundle.js';
import { MAX_LISTED_RUNS } from './constants.js';

export type NewInstallation = Omit<typeof t.ciInstallations.$inferInsert, 'id' | 'settledRuns'>;
export type NewCiRun = Omit<typeof t.ciRuns.$inferInsert, 'id' | 'agentRunId'>;
export type NewCiAgentRun = typeof t.agentRuns.$inferInsert;
export type InstallationWithAgent = CiInstallationRow & { agentName: string };
export type RunKey = { workflowRunId: number; runAttempt: number; agentSlug: string };

export class CiRepository {
  constructor(private readonly db: Db) {}

  async findRepo(workspaceId: string, fullName: string): Promise<RepoRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, fullName)));
    return row;
  }

  /** Repository-scoped memory only: `global` / `team` rows are not exported. */
  async repoMemory(workspaceId: string, repoId: string): Promise<MemoryEntry[]> {
    return this.db
      .select({ kind: t.memory.kind, content: t.memory.content, confidence: t.memory.confidence })
      .from(t.memory)
      .where(
        and(
          eq(t.memory.workspaceId, workspaceId),
          eq(t.memory.repoId, repoId),
          eq(t.memory.scope, 'repo'),
        ),
      )
      .orderBy(asc(t.memory.createdAt), asc(t.memory.id));
  }

  // ---- installations ----

  async listInstallations(workspaceId: string): Promise<InstallationWithAgent[]> {
    const rows = await this.db
      .select({ installation: t.ciInstallations, agentName: t.agents.name })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.ciInstallations.agentId, t.agents.id))
      .where(eq(t.ciInstallations.workspaceId, workspaceId))
      .orderBy(asc(t.ciInstallations.repo), asc(t.ciInstallations.slug));
    return rows.map((r) => ({ ...r.installation, agentName: r.agentName }));
  }

  async listByRepo(workspaceId: string, repo: string): Promise<CiInstallationRow[]> {
    return this.db
      .select()
      .from(t.ciInstallations)
      .where(
        and(eq(t.ciInstallations.workspaceId, workspaceId), eq(t.ciInstallations.repo, repo)),
      )
      .orderBy(asc(t.ciInstallations.slug));
  }

  async listByAgent(workspaceId: string, agentId: string): Promise<CiInstallationRow[]> {
    return this.db
      .select()
      .from(t.ciInstallations)
      .where(
        and(
          eq(t.ciInstallations.workspaceId, workspaceId),
          eq(t.ciInstallations.agentId, agentId),
        ),
      )
      .orderBy(asc(t.ciInstallations.repo));
  }

  /**
   * One row per agent and repository. The export replaced the runner and the
   * workflow for every agent of the repository, so all its rows get those.
   */
  async saveInstallation(values: NewInstallation): Promise<CiInstallationRow> {
    return this.db.transaction(async (tx) => {
      const installedAt = new Date();
      const [row] = await tx
        .insert(t.ciInstallations)
        .values({ ...values, installedAt })
        .onConflictDoUpdate({
          target: [t.ciInstallations.agentId, t.ciInstallations.repo],
          set: { ...values, installedAt },
        })
        .returning();
      await tx
        .update(t.ciInstallations)
        .set({
          runnerHash: values.runnerHash,
          workflowHash: values.workflowHash,
          workflowVersion: values.workflowVersion,
        })
        .where(
          and(
            eq(t.ciInstallations.workspaceId, values.workspaceId),
            eq(t.ciInstallations.repo, values.repo),
          ),
        );
      return row!;
    });
  }

  async setActive(workspaceId: string, id: string): Promise<void> {
    await this.db
      .update(t.ciInstallations)
      .set({ state: 'active' })
      .where(and(eq(t.ciInstallations.workspaceId, workspaceId), eq(t.ciInstallations.id, id)));
  }

  async setSettledRuns(workspaceId: string, id: string, settledRuns: string[]): Promise<void> {
    await this.db
      .update(t.ciInstallations)
      .set({ settledRuns })
      .where(and(eq(t.ciInstallations.workspaceId, workspaceId), eq(t.ciInstallations.id, id)));
  }

  // ---- runs ----

  async latestRuns(
    workspaceId: string,
    installationIds: string[],
  ): Promise<Map<string, { status: CiRunRow['status']; ranAt: Date | null }>> {
    if (installationIds.length === 0) return new Map();
    const rows = await this.db
      .selectDistinctOn([t.ciRuns.ciInstallationId], {
        id: t.ciRuns.ciInstallationId,
        status: t.ciRuns.status,
        ranAt: t.ciRuns.ranAt,
      })
      .from(t.ciRuns)
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          inArray(t.ciRuns.ciInstallationId, installationIds),
        ),
      )
      .orderBy(t.ciRuns.ciInstallationId, sql`${t.ciRuns.ranAt} desc nulls last`);
    return new Map(rows.map((r) => [r.id!, { status: r.status, ranAt: r.ranAt }]));
  }

  async listRuns(
    workspaceId: string,
    query: CiRunsQuery,
  ): Promise<{ run: CiRunRow; repoId: string | null }[]> {
    const since = query.days ? new Date(Date.now() - query.days * 86_400_000) : undefined;
    return this.db
      .select({ run: t.ciRuns, repoId: t.pullRequests.repoId })
      .from(t.ciRuns)
      .leftJoin(t.pullRequests, eq(t.ciRuns.prId, t.pullRequests.id))
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          since ? gte(t.ciRuns.ranAt, since) : undefined,
          query.agent_id ? eq(t.ciRuns.agentId, query.agent_id) : undefined,
          query.repo ? eq(t.ciRuns.repo, query.repo) : undefined,
          query.status ? eq(t.ciRuns.status, query.status) : undefined,
          query.installation_id
            ? eq(t.ciRuns.ciInstallationId, query.installation_id)
            : undefined,
        ),
      )
      .orderBy(sql`${t.ciRuns.ranAt} desc nulls last`, desc(t.ciRuns.id))
      .limit(MAX_LISTED_RUNS);
  }

  async runningRuns(workspaceId: string, repo: string): Promise<CiRunRow[]> {
    return this.db
      .select()
      .from(t.ciRuns)
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          eq(t.ciRuns.repo, repo),
          eq(t.ciRuns.status, 'running'),
        ),
      );
  }

  /** The stored rows of one workflow run, all attempts. */
  async storedJobs(
    workspaceId: string,
    repo: string,
    workflowRunId: number,
  ): Promise<{ runAttempt: number; agentSlug: string; status: CiRunRow['status'] }[]> {
    return this.db
      .select({
        runAttempt: t.ciRuns.runAttempt,
        agentSlug: t.ciRuns.agentSlug,
        status: t.ciRuns.status,
      })
      .from(t.ciRuns)
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          eq(t.ciRuns.repo, repo),
          eq(t.ciRuns.workflowRunId, workflowRunId),
        ),
      );
  }

  async findPullId(workspaceId: string, repo: string, number: number): Promise<string | null> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
      .where(
        and(
          eq(t.repos.workspaceId, workspaceId),
          eq(t.repos.fullName, repo),
          eq(t.pullRequests.number, number),
        ),
      );
    return row?.id ?? null;
  }

  /** false when the job is already stored. */
  async addRunningRun(values: NewCiRun): Promise<boolean> {
    const rows = await this.db
      .insert(t.ciRuns)
      .values(values)
      .onConflictDoNothing()
      .returning({ id: t.ciRuns.id });
    return rows.length > 0;
  }

  async failRunningRun(workspaceId: string, id: string, failureReason: string): Promise<void> {
    await this.db
      .update(t.ciRuns)
      .set({ status: 'failed', failureReason })
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          eq(t.ciRuns.id, id),
          eq(t.ciRuns.status, 'running'),
        ),
      );
  }

  /** Deleting an agent removes its installations, so nothing would ever finish these rows (EC-08). */
  async failOrphanedRuns(workspaceId: string, failureReason: string): Promise<CiRunRow[]> {
    return this.db
      .update(t.ciRuns)
      .set({ status: 'failed', failureReason })
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          isNull(t.ciRuns.ciInstallationId),
          eq(t.ciRuns.status, 'running'),
        ),
      )
      .returning();
  }

  async deleteRunningRun(workspaceId: string, repo: string, key: RunKey): Promise<void> {
    await this.db
      .delete(t.ciRuns)
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          eq(t.ciRuns.repo, repo),
          eq(t.ciRuns.workflowRunId, key.workflowRunId),
          eq(t.ciRuns.runAttempt, key.runAttempt),
          eq(t.ciRuns.agentSlug, key.agentSlug),
          eq(t.ciRuns.status, 'running'),
        ),
      );
  }

  /**
   * Insert a final run, or finish a `running` one; a stored final run stays as
   * it is, and the `agent_runs` row is rolled back with it. false = nothing written.
   */
  async storeFinalRun(values: NewCiRun, agentRun: NewCiAgentRun | null): Promise<boolean> {
    try {
      await this.db.transaction(async (tx) => {
        let agentRunId: string | null = null;
        if (agentRun) {
          const [inserted] = await tx
            .insert(t.agentRuns)
            .values(agentRun)
            .returning({ id: t.agentRuns.id });
          agentRunId = inserted!.id;
        }
        const written = await tx
          .insert(t.ciRuns)
          .values({ ...values, agentRunId })
          .onConflictDoUpdate({
            target: [
              t.ciRuns.workspaceId,
              t.ciRuns.repo,
              t.ciRuns.workflowRunId,
              t.ciRuns.runAttempt,
              t.ciRuns.agentSlug,
            ],
            set: { ...values, agentRunId },
            setWhere: eq(t.ciRuns.status, 'running'),
          })
          .returning({ id: t.ciRuns.id });
        if (written.length === 0) tx.rollback();
      });
      return true;
    } catch (err) {
      if (err instanceof TransactionRollbackError) return false;
      throw err;
    }
  }
}
