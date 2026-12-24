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
