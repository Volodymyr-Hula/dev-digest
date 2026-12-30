import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { DEFAULT_WORKSPACE_NAME, seed } from '../src/db/seed.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

/** `GET /pulls/:id` — import from GitHub and the offline fallback (server/specs/pr-import.md PI-11..PI-13). */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('PR detail import (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;
  const apps: Awaited<ReturnType<typeof buildApp>>[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db
      .select()
      .from(t.workspaces)
      .where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });
  afterEach(async () => {
    for (const app of apps.splice(0)) await app.close();
  });

  const db = () => pg.handle.db;

  async function boot(github: MockGitHubClient) {
    const app = await buildApp({ config: config(), db: db(), overrides: { github } });
    apps.push(app);
    return app;
  }

  async function setupPr(ws = workspaceId) {
    const name = `detail-api-${seq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 482,
        title: 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'a1b2c3d4',
        status: 'open',
      })
      .returning();
    return pr!;
  }

  const files = ['a.ts', 'b.ts', 'c.ts'].map((path) => ({ path, additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+x' }));

  it('parallel imports of one PR all succeed and leave one copy of its files and commits', async () => {
    const app = await boot(new MockGitHubClient({ detail: { files, body: 'From GitHub' } }));
    const pr = await setupPr();

    const answers = await Promise.all(
      Array.from({ length: 8 }, () => app.inject({ method: 'GET', url: `/pulls/${pr.id}` })),
    );

    expect(answers.map((r) => r.statusCode)).toEqual(Array(8).fill(200));
    const stored = await db().select().from(t.prFiles).where(eq(t.prFiles.prId, pr.id));
    expect(stored.map((f) => f.path).sort()).toEqual(['a.ts', 'b.ts', 'c.ts']);
    expect(await db().select().from(t.prCommits).where(eq(t.prCommits.prId, pr.id))).toHaveLength(1);
    const [row] = await db().select().from(t.pullRequests).where(eq(t.pullRequests.id, pr.id));
    expect(row).toMatchObject({ body: 'From GitHub', additions: 247, deletions: 38, filesCount: 9 });
  });

  it('serves the stored files and commits when GitHub fails', async () => {
    const github = new MockGitHubClient({ detail: { files } });
    const app = await boot(github);
    const pr = await setupPr();
    await app.inject({ method: 'GET', url: `/pulls/${pr.id}` });
    vi.spyOn(github, 'getPullRequest').mockRejectedValue(new Error('offline'));

    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}` });

    expect(res.statusCode).toBe(200);
    const detail = res.json();
    expect(detail).toMatchObject({ id: pr.id, number: 482, head_sha: 'a1b2c3d4', files_count: 9 });
    expect(detail.files.map((f: { path: string }) => f.path).sort()).toEqual(['a.ts', 'b.ts', 'c.ts']);
    expect(detail.commits).toHaveLength(1);
  });

  it('answers 404 for a PR of another workspace', async () => {
    const app = await boot(new MockGitHubClient());
    const [other] = await db().insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const foreign = await setupPr(other!.id);
    const res = await app.inject({ method: 'GET', url: `/pulls/${foreign.id}` });
    expect(res.statusCode).toBe(404);
  });
});
