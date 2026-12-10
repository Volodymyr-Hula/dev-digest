import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { PullRow, RepoRow } from '../../db/rows.js';
import type { PrBrief } from '@devdigest/shared';

export type { PullRow, RepoRow };

/** Data access for `pr_brief` and the brief's `agent_runs` rows. The only Drizzle in the module. */
export class BriefRepository {
  constructor(private readonly db: Db) {}

  /** The PR, when it belongs to the workspace. */
  async getPull(workspaceId: string, prId: string): Promise<PullRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  async getRepo(workspaceId: string, repoId: string): Promise<RepoRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  /** The stored brief json as written (unvalidated), or undefined when none. */
  async getBrief(prId: string): Promise<unknown> {
    const [row] = await this.db.select({ json: t.prBrief.json }).from(t.prBrief).where(eq(t.prBrief.prId, prId));
    return row?.json;
  }

  /** One brief per PR: a new generation replaces the previous one. */
  async upsertBrief(prId: string, json: PrBrief): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, json })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json } });
  }

  /** An `agent_runs` row (kind='brief', no agent) in `running` state; returns its id. */
  async createBriefRun(values: {
    workspaceId: string;
    prId: string;
    provider: string;
    model: string;
  }): Promise<string> {
    const [row] = await this.db
      .insert(t.agentRuns)
      .values({
        workspaceId: values.workspaceId,
        agentId: null,
        prId: values.prId,
        provider: values.provider,
        model: values.model,
        kind: 'brief',
        status: 'running',
        source: 'local',
      })
      .returning({ id: t.agentRuns.id });
    return row!.id;
  }

  async completeBriefRun(
    runId: string,
    values: {
      status: 'done' | 'failed';
      durationMs: number;
      tokensIn: number;
      tokensOut: number;
      costUsd: number | null;
      attempts: number | null;
      error?: string | null;
    },
  ): Promise<void> {
    await this.db
      .update(t.agentRuns)
      .set({
        status: values.status,
        durationMs: values.durationMs,
        tokensIn: values.tokensIn,
        tokensOut: values.tokensOut,
        costUsd: values.costUsd,
        attempts: values.attempts,
        findingsCount: 0,
        grounding: 'n/a',
        error: values.error ?? null,
      })
      .where(eq(t.agentRuns.id, runId));
  }
}
