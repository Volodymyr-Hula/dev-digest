import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { ESTIMATE_SAMPLE_SIZE } from './constants.js';
import type {
  AgentRunRecord,
  EstimateRecord,
  MultiAgentRunRecord,
  RunReviewRecord,
} from './types.js';

/** Read-only data access of the multi-agent view. Every query is workspace-scoped. */
export class MultiAgentRepository {
  constructor(private readonly db: Db) {}

  async getRun(workspaceId: string, id: string): Promise<MultiAgentRunRecord | undefined> {
    const [row] = await this.db
      .select({
        id: t.multiAgentRuns.id,
        prId: t.multiAgentRuns.prId,
        ranAt: t.multiAgentRuns.ranAt,
        prNumber: t.pullRequests.number,
        prTitle: t.pullRequests.title,
        headSha: t.pullRequests.headSha,
      })
      .from(t.multiAgentRuns)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
      .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.id, id)));
    return row;
  }

  /** The review runs of one multi-agent run, each with its agent's current name. */
  async agentRuns(workspaceId: string, multiAgentRunId: string): Promise<AgentRunRecord[]> {
    return this.db
      .select({ run: t.agentRuns, currentAgentName: t.agents.name })
      .from(t.agentRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.multiAgentRunId, multiAgentRunId),
          eq(t.agentRuns.kind, 'review'),
        ),
      );
  }

  /** The reviews those runs produced, findings in file and line order. */
  async reviewsByRunIds(workspaceId: string, runIds: string[]): Promise<RunReviewRecord[]> {
    if (runIds.length === 0) return [];
    const reviews = await this.db
      .select()
      .from(t.reviews)
      .where(
        and(
          eq(t.reviews.workspaceId, workspaceId),
          eq(t.reviews.kind, 'review'),
          inArray(t.reviews.runId, runIds),
        ),
      );
    if (reviews.length === 0) return [];
    const findings = await this.db
      .select()
      .from(t.findings)
      .where(
        inArray(
          t.findings.reviewId,
          reviews.map((r) => r.id),
        ),
      )
      .orderBy(asc(t.findings.file), asc(t.findings.startLine), asc(t.findings.id));
    return reviews.map((r) => ({
      runId: r.runId!,
      verdict: r.verdict,
      summary: r.summary,
      score: r.score,
      findings: findings.filter((f) => f.reviewId === r.id),
    }));
  }

  async latestForPull(
    workspaceId: string,
    prId: string,
  ): Promise<{ id: string; ranAt: Date } | undefined> {
    const [row] = await this.db
      .select({ id: t.multiAgentRuns.id, ranAt: t.multiAgentRuns.ranAt })
      .from(t.multiAgentRuns)
      .where(
        and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.prId, prId)),
      )
      .orderBy(desc(t.multiAgentRuns.ranAt), desc(t.multiAgentRuns.id))
      .limit(1);
    return row;
  }

  /**
   * One row per agent of the workspace: means over its latest successful review runs on the
   * model it has now.
   */
  async estimates(workspaceId: string): Promise<EstimateRecord[]> {
    const ranked = this.db
      .select({
        agentId: t.agentRuns.agentId,
        durationMs: t.agentRuns.durationMs,
        costUsd: t.agentRuns.costUsd,
        position: sql<number>`row_number() over (partition by ${t.agentRuns.agentId} order by ${t.agentRuns.ranAt} desc, ${t.agentRuns.id} desc)`.as(
          'position',
        ),
      })
      .from(t.agentRuns)
      .innerJoin(
        t.agents,
        and(eq(t.agents.id, t.agentRuns.agentId), eq(t.agents.model, t.agentRuns.model)),
      )
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.kind, 'review'),
          eq(t.agentRuns.status, 'done'),
        ),
      )
      .as('ranked');

    // postgres-js returns `numeric` as a string, hence the casts.
    return this.db
      .select({
        agentId: t.agents.id,
        avgDurationMs: sql<number | null>`avg(${ranked.durationMs})::float8`,
        avgCostUsd: sql<number | null>`avg(${ranked.costUsd})::float8`,
        sampleSize: sql<number>`count(${ranked.agentId})::int`,
      })
      .from(t.agents)
      .leftJoin(
        ranked,
        and(eq(ranked.agentId, t.agents.id), lte(ranked.position, ESTIMATE_SAMPLE_SIZE)),
      )
      .where(eq(t.agents.workspaceId, workspaceId))
      .groupBy(t.agents.id)
      .orderBy(asc(t.agents.name), asc(t.agents.id));
  }
}
