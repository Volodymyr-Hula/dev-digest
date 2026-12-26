/**
 * `POST /findings/:id/learn` on real Postgres (spec: specs/multi-agent-review.md, plan T-012).
 * Covers AC-056, AC-057, NFR-07 and the `memory_id` the review reads carry.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const TITLE = 'Hardcoded Stripe secret key';
const RATIONALE = 'A live key is committed to the repository.';
const SUGGESTION = 'Read the key from an environment variable.';

d('learn from a finding (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let seq = 0;

  const db = () => pg.handle.db;

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const [ws] = await db().select().from(t.workspaces);
    workspaceId = ws!.id;
    const [other] = await db().insert(t.workspaces).values({ name: 'Another workspace' }).returning();
    otherWorkspaceId = other!.id;
    const llm = new MockLLMProvider('openai', {});
    app = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        github: new MockGitHubClient({ pulls: [] }),
        llm: { openai: llm, openrouter: llm },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  async function post(url: string) {
    const res = await app.inject({ method: 'POST', url });
    return { status: res.statusCode, body: res.json() };
  }

  /** A repo, a PR and one review of it with the given findings. */
  async function createFindings(overs: Partial<typeof t.findings.$inferInsert>[] = [{}], ws = workspaceId) {
    const name = `learn-${seq++}`;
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
        status: 'needs_review',
      })
      .returning();
    const [review] = await db()
      .insert(t.reviews)
      .values({ workspaceId: ws, prId: pr!.id, kind: 'review', verdict: 'comment', summary: 's', score: 50, model: 'm' })
      .returning();
    const findings = await db()
      .insert(t.findings)
      .values(
        overs.map((over, i) => ({
          reviewId: review!.id,
          file: 'src/config.ts',
          startLine: 11 + i * 10,
          endLine: 12 + i * 10,
          severity: 'CRITICAL',
          category: 'security',
          title: TITLE,
          rationale: RATIONALE,
          suggestion: SUGGESTION,
          confidence: 0.9,
          ...over,
        })),
      )
      .returning();
    return { repo: repo!, pr: pr!, findings, findingId: findings[0]!.id };
  }

  const entriesOf = (findingId: string) => db().select().from(t.memory).where(eq(t.memory.sourceFindingId, findingId));

  it('stores one repo-scoped "learning" entry with the finding text and a reference to it, and returns the finding with its id (AC-056)', async () => {
    const { repo, findingId } = await createFindings([{ startLine: 137, endLine: 142, confidence: 0.73 }]);

    const res = await post(`/findings/${findingId}/learn`);

    expect(res.status).toBe(200);
    const rows = await entriesOf(findingId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      workspaceId,
      repoId: repo.id,
      scope: 'repo',
      kind: 'learning',
      sourceFindingId: findingId,
      confidence: 0.73,
      sources: [{ pr: 482, context: expect.stringContaining('src/config.ts:137-142') }],
    });
    expect(rows[0]!.content).toContain(TITLE);
    expect(rows[0]!.content).toContain(RATIONALE);
    expect(rows[0]!.content).toContain(SUGGESTION);
    expect(res.body.finding).toMatchObject({
      id: findingId,
      title: TITLE,
      memory_id: rows[0]!.id,
      accepted_at: null,
      dismissed_at: null,
    });
  });

  it('a second Learn returns the existing entry without creating or rewriting one (AC-057)', async () => {
    const { findingId } = await createFindings([{ suggestion: null }]);

    const first = await post(`/findings/${findingId}/learn`);
    const [stored] = await entriesOf(findingId);
    const second = await post(`/findings/${findingId}/learn`);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.finding.memory_id).toBe(stored!.id);
    expect(await entriesOf(findingId)).toEqual([stored]);
    // A finding without a suggestion leaves no placeholder in the stored text.
    expect(stored!.content).not.toMatch(/\b(null|undefined)\b/);
  });

  it('two Learn calls running at once both succeed with the same id and leave one row (AC-057)', async () => {
    const { findingId } = await createFindings();
    // Hold writes to `memory` (reads stay possible) until both calls wait to insert, so that
    // neither can see the other's entry beforehand.
    const blocker = postgres(pg.url, { max: 1 });
    let calls: Promise<Awaited<ReturnType<typeof post>>[]> | undefined;
    let waiting = 0;
    try {
      await blocker.begin(async (tx) => {
        await tx`LOCK TABLE memory IN EXCLUSIVE MODE`;
        calls = Promise.all([post(`/findings/${findingId}/learn`), post(`/findings/${findingId}/learn`)]);
        for (let i = 0; i < 200 && waiting < 2; i++) {
          await new Promise((r) => setTimeout(r, 25));
          const [row] = await tx`
            select count(*)::int as n from pg_locks where relation = 'memory'::regclass and not granted`;
          waiting = row!.n as number;
        }
      });
    } finally {
      await blocker.end({ timeout: 5 });
    }
    const [one, two] = await calls!;

    expect(waiting).toBe(2);
    expect([one!.status, two!.status]).toEqual([200, 200]);
    const rows = await entriesOf(findingId);
    expect(rows).toHaveLength(1);
    expect(one!.body.finding.memory_id).toBe(rows[0]!.id);
    expect(two!.body.finding.memory_id).toBe(rows[0]!.id);
  });

  it('GET /pulls/:id/reviews and a later accept carry memory_id only on the learned finding', async () => {
    const { pr, findings } = await createFindings([{}, { title: 'Second finding' }]);
    const [learned, untouched] = findings;
    const memoryIds = async () => {
      const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` });
      expect(res.statusCode).toBe(200);
      const list = res.json()[0].findings as { id: string; memory_id: string | null }[];
      return Object.fromEntries(list.map((f) => [f.id, f.memory_id]));
    };
    expect(await memoryIds()).toEqual({ [learned!.id]: null, [untouched!.id]: null });

    const res = await post(`/findings/${learned!.id}/learn`);
    const memoryId = res.body.finding.memory_id as string;

    expect(memoryId).toEqual(expect.any(String));
    expect(await memoryIds()).toEqual({ [learned!.id]: memoryId, [untouched!.id]: null });
    const accepted = await post(`/findings/${learned!.id}/accept`);
    expect(accepted.body.finding.memory_id).toBe(memoryId);
    expect(accepted.body.finding.accepted_at).toEqual(expect.any(String));
  });

  it('answers 404 for an unknown finding and for a finding of another workspace, storing nothing (NFR-07)', async () => {
    const foreign = await createFindings([{}], otherWorkspaceId);
    const before = await db().select().from(t.memory);

    for (const id of [UNKNOWN_ID, foreign.findingId]) {
      const res = await post(`/findings/${id}/learn`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }

    expect(await db().select().from(t.memory)).toHaveLength(before.length);
  });
});
