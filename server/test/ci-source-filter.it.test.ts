import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrMeta, RunSummary } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

/**
 * CI runs stay off the PR screens (specs/export-to-ci.md AC-069): run history,
 * active-run list and PR cost total ignore `agent_runs.source = 'ci'`.
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('CI-sourced runs on PR screens (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let repoId: string;
  /** Has local and CI runs. */
  let mixedPr: string;
  /** Has CI runs only. */
  let ciOnlyPr: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    const workspaceId = ws!.id;

    app = await buildApp({
      config: config(),
      db,
      overrides: { embedder: new MockEmbedder(), github: new MockGitHubClient({ pulls: [] }) },
    });

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'ci-filter', fullName: 'acme/ci-filter' })
      .returning();
    repoId = repo!.id;

    const addPr = async (number: number) => {
      const [pr] = await db
        .insert(t.pullRequests)
        .values({
          workspaceId,
          repoId,
          number,
          title: `PR ${number}`,
          author: 'marisa.koch',
          branch: `feat/${number}`,
          base: 'main',
          headSha: 'a'.repeat(40),
          // Non-zero size: the list does not try to backfill it from GitHub.
          additions: 1,
          deletions: 0,
          filesCount: 1,
          status: 'open',
        })
        .returning();
      return pr!.id;
    };
    mixedPr = await addPr(1);
    ciOnlyPr = await addPr(2);

    // Inserted after buildApp, whose boot reaper fails every `running` row.
    const addRun = async (
      key: string,
      prId: string,
      source: 'local' | 'ci',
      status: string,
      costUsd: number | null,
      minute: number,
    ) => {
      const [run] = await db
        .insert(t.agentRuns)
        .values({
          workspaceId,
          prId,
          source,
          status,
          costUsd,
          ranAt: new Date(Date.UTC(2026, 0, 15, 12, minute)),
        })
        .returning();
      ids[key] = run!.id;
    };
    await addRun('localDone', mixedPr, 'local', 'done', 0.5, 1);
    await addRun('localDone2', mixedPr, 'local', 'done', 0.25, 2);
    await addRun('localRunning', mixedPr, 'local', 'running', null, 3);
    await addRun('ciDone', mixedPr, 'ci', 'done', 4, 4);
    await addRun('ciRunning', mixedPr, 'ci', 'running', null, 5);
    await addRun('ciOnlyDone', ciOnlyPr, 'ci', 'done', 8, 6);
    await addRun('ciOnlyRunning', ciOnlyPr, 'ci', 'running', null, 7);
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const get = async <T>(url: string): Promise<T> => {
    const res = await app.inject({ method: 'GET', url });
    // Every read below is a successful request.
    expect(res.statusCode).toBe(200);
    return res.json() as T;
  };

  it('AC-069: the PR run history lists local runs only', async () => {
    const mixed = await get<RunSummary[]>(`/pulls/${mixedPr}/runs`);
    // Newest first, without the newer CI rows.
    expect(mixed.map((r) => r.run_id)).toEqual([ids.localRunning, ids.localDone2, ids.localDone]);

    // A PR reviewed only in CI has no history.
    await expect(get<RunSummary[]>(`/pulls/${ciOnlyPr}/runs`)).resolves.toEqual([]);
  });

  it('AC-069: the active-run list holds local running runs only', async () => {
    const mixed = await get<{ run_id: string }[]>(`/pulls/${mixedPr}/runs/active`);
    // The CI run in progress is not shown as running in the studio.
    expect(mixed.map((r) => r.run_id)).toEqual([ids.localRunning]);

    // Nothing is running locally on the CI-only PR.
    await expect(get<unknown[]>(`/pulls/${ciOnlyPr}/runs/active`)).resolves.toEqual([]);
  });

  it('AC-069: the PR cost total sums local runs only', async () => {
    const pulls = await get<PrMeta[]>(`/repos/${repoId}/pulls`);
    const byId = new Map(pulls.map((p) => [p.id, p]));

    // 0.5 + 0.25; the 4 USD spent in CI is not added.
    expect(byId.get(mixedPr)?.cost_usd).toBe(0.75);
    // With CI spend only there is no studio cost to show.
    expect(byId.get(ciOnlyPr)).toBeDefined();
    expect(byId.get(ciOnlyPr)?.cost_usd).toBeNull();
  });
});
