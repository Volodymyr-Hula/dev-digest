import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { JobRow } from '../../db/rows.js';
import { ONBOARDING_JOB_KIND } from './constants.js';
import type { GenerationStats } from './types.js';

export type { JobRow };

export interface OnboardingRepo {
  id: string;
  owner: string;
  name: string;
}

export interface StoredTour {
  /** Untrusted until parsed with `OnboardingTour` (an older or foreign shape reads as no tour). */
  json: unknown;
  generatedAt: Date;
}

/** Data access for `onboarding` (+ the generation's `jobs` rows). The only Drizzle in the module. */
export class OnboardingRepository {
  constructor(private readonly db: Db) {}

  /** The repo's clone coordinates, when it belongs to the workspace. */
  async getRepo(workspaceId: string, repoId: string): Promise<OnboardingRepo | undefined> {
    const [row] = await this.db
      .select({ id: t.repos.id, owner: t.repos.owner, name: t.repos.name })
      .from(t.repos)
      .where(and(eq(t.repos.id, repoId), eq(t.repos.workspaceId, workspaceId)));
    return row;
  }

  async getTour(repoId: string): Promise<StoredTour | undefined> {
    const [row] = await this.db
      .select({ json: t.onboarding.json, generatedAt: t.onboarding.generatedAt })
      .from(t.onboarding)
      .where(eq(t.onboarding.repoId, repoId));
    return row;
  }

  /** One statement: insert or replace the repo's tour atomically (a failed run never touches it). */
  async upsertTour(repoId: string, json: unknown, generatedAt: Date): Promise<void> {
    await this.db
      .insert(t.onboarding)
      .values({ repoId, json: json as object, generatedAt })
      .onConflictDoUpdate({ target: t.onboarding.repoId, set: { json: json as object, generatedAt } });
  }

  /** Latest generation job for the repo (any status). */
  async latestGenerationJob(workspaceId: string, repoId: string): Promise<JobRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.jobs)
      .where(
        and(
          eq(t.jobs.workspaceId, workspaceId),
          eq(t.jobs.kind, ONBOARDING_JOB_KIND),
          sql`${t.jobs.payload}->>'repoId' = ${repoId}`,
        ),
      )
      .orderBy(desc(t.jobs.scheduledAt))
      .limit(1);
    return row;
  }

  /** Merge observability extras (model, dropped counts) into the job's payload (NFR-06). */
  async recordJobStats(jobId: string, stats: GenerationStats): Promise<void> {
    await this.db
      .update(t.jobs)
      .set({ payload: sql`coalesce(${t.jobs.payload}, '{}'::jsonb) || ${JSON.stringify(stats)}::jsonb` })
      .where(eq(t.jobs.id, jobId));
  }
}
