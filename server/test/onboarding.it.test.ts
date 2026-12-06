import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { rm } from 'node:fs/promises';
import { and, eq, sql } from 'drizzle-orm';
import {
  FEATURE_MODELS,
  OnboardingResponse,
  type StructuredRequest,
  type StructuredResult,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { TempCloneGit, insertRepo, makeCloneRoot } from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

/**
 * Onboarding tour lifecycle against a real Postgres (SPEC-02 T-011):
 * GET before / POST 202 / 409 while running / GET after, failure keeps the
 * previous row, job payload extras, 404s, not_indexed, NFR-01 (GET makes no
 * LLM or git call). Self-skips without Docker.
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv);

const UNKNOWN_REPO = '00000000-0000-0000-0000-000000000000';
const SHA = 'deadbeef1';
const INDEXED = ['src/a.ts', 'src/b.ts', 'src/c.ts'];
const FILES: Record<string, string> = {
  'README.md': '# Acme web\n\nRun `pnpm dev`.\n// TODO: split the router\n',
  'package.json': JSON.stringify({ scripts: { dev: 'next dev', test: 'vitest' } }),
  'src/a.ts': 'export const a = 1;\n',
};

const defaultOnboarding = FEATURE_MODELS.find((f) => f.id === 'onboarding')!;

const DRAFT = {
  architecture: { summary: 'A small web app.', diagram: 'flowchart LR\n  A["web"] --> B["api"]' },
  critical_paths: [
    { path: 'src/a.ts', reason: 'entry point' },
    { path: 'src/ghost.ts', reason: 'not in the index' },
  ],
  run_steps: [
    { command: 'pnpm dev', source_path: 'package.json' },
    { command: 'pnpm nope', source_path: 'package.json' },
    { command: 'make up', source_path: 'Makefile' },
  ],
  reading_path: [{ path: 'src/b.ts', reason: 'next' }],
  first_tasks: [{ title: 'Split the router', why: 'a TODO says so', paths: ['src/c.ts'] }],
};

const DRAFT_V2 = { ...DRAFT, architecture: { summary: 'Second version.', diagram: null } };

const ALL_INVENTED = {
  architecture: { summary: '', diagram: null },
  critical_paths: [{ path: 'ghost.ts', reason: 'x' }],
  run_steps: [],
  reading_path: [],
  first_tasks: [],
};

/** Mock model whose next call can be gated (to observe a running job) or made to fail. */
class ControlledLLM extends MockLLMProvider {
  draft: unknown = DRAFT;
  fail = false;
  gate: Promise<void> | null = null;

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (this.gate) await this.gate;
    if (this.fail) {
      this.calls.push({ method: 'completeStructured', req });
      throw new Error('provider exploded');
    }
    this.calls.push({ method: 'completeStructured', req });
    const parsed = (req.schema as { parse(x: unknown): T }).parse(this.draft);
    return {
      data: parsed,
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      raw: JSON.stringify(this.draft),
      attempts: 1,
    };
  }
}

d('onboarding tour API (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let cloneRoot: string;
  let git: TempCloneGit;
  let llm: ControlledLLM;
  let anthropic: ControlledLLM;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    cloneRoot = await makeCloneRoot();
    git = new TempCloneGit(cloneRoot);
    llm = new ControlledLLM('openai');
    anthropic = new ControlledLLM('anthropic');
    app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git,
        github: new MockGitHubClient({ pulls: [] }),
        // the registry default for `onboarding` is openrouter
        llm: { openrouter: llm, anthropic },
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (cloneRoot) await rm(cloneRoot, { recursive: true, force: true });
  });

  const db = () => pg.handle.db;
  const get = (repoId: string) => app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` });
  const post = (repoId: string) => app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding/generate` });
  const jobsOf = (repoId: string) =>
    db()
      .select()
      .from(t.jobs)
      .where(and(eq(t.jobs.kind, 'onboarding.generate'), sql`${t.jobs.payload}->>'repoId' = ${repoId}`));

  /** A cloned repo with an index row and `file_rank` rows (and import edges a -> b -> c). */
  async function indexedRepo(opts: { files?: Record<string, string>; sha?: string; filesIndexed?: number } = {}) {
    const repo = await insertRepo(db(), workspaceId, cloneRoot, opts.files ?? FILES);
    await db().insert(t.repoIndexState).values({
      repoId: repo.id,
      lastIndexedSha: opts.sha ?? SHA,
      indexerVersion: 1,
      status: 'full',
      filesIndexed: opts.filesIndexed ?? INDEXED.length,
    });
    await db()
      .insert(t.fileRank)
      .values(
        INDEXED.map((filePath, i) => ({
          repoId: repo.id,
          filePath,
          pagerank: 0.5 - i * 0.1,
          hotness: 0,
          rank: 0.5 - i * 0.1,
          percentile: 90 - i,
        })),
      );
    await db()
      .insert(t.fileEdges)
      .values([
        { repoId: repo.id, fromFile: 'src/a.ts', toFile: 'src/b.ts' },
        { repoId: repo.id, fromFile: 'src/b.ts', toFile: 'src/c.ts' },
      ]);
    return repo;
  }

  const reset = () => {
    llm.calls = [];
    llm.draft = DRAFT;
    llm.fail = false;
    llm.gate = null;
  };

  it('lifecycle: empty GET, 202, 409 while running, then the grounded tour with meta (AC-021, AC-022, AC-027, NFR-01, NFR-06)', async () => {
    reset();
    const repo = await indexedRepo();
    const cloneSpy = vi.spyOn(git, 'clonePathFor');

    // GET before: no tour, no job; index state from the DB; no LLM, no git call (NFR-01)
    const before = await get(repo.id);
    expect(before.statusCode).toBe(200);
    expect(OnboardingResponse.safeParse(before.json()).success).toBe(true);
    expect(before.json()).toEqual({
      tour: null,
      generation: null,
      index: { last_indexed_sha: SHA, files_indexed: 3, status: 'full' },
    });
    expect(llm.calls).toHaveLength(0);
    expect(cloneSpy).not.toHaveBeenCalled();

    // POST: 202 + jobId; the (gated) model keeps the job running
    let release!: () => void;
    llm.gate = new Promise<void>((r) => (release = r));
    const started = await post(repo.id);
    expect(started.statusCode).toBe(202);
    const { jobId } = started.json() as { jobId: string };
    expect(jobId).toMatch(/^[0-9a-f-]{36}$/);

    // second POST while the first is queued/running: 409 generation_active, nothing enqueued
    const again = await post(repo.id);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('generation_active');
    expect(await jobsOf(repo.id)).toHaveLength(1);

    // GET while running: no tour yet, generation active (AC-025)
    const during = (await get(repo.id)).json();
    expect(during.tour).toBeNull();
    expect(['queued', 'running']).toContain(during.generation.status);

    release();
    await app.container.jobs.onIdle();

    // GET after: the grounded tour with meta (AC-052/062/063 through the real wiring)
    const after = await get(repo.id);
    expect(after.statusCode).toBe(200);
    const body = after.json();
    expect(OnboardingResponse.safeParse(body).success).toBe(true);
    expect(body.generation).toMatchObject({ status: 'succeeded', error: null, error_code: null });
    expect(body.generation.finished_at).not.toBeNull();
    expect(body.tour.critical_paths).toEqual([{ path: 'src/a.ts', reason: 'entry point' }]);
    expect(body.tour.reading_path).toEqual([{ path: 'src/b.ts', reason: 'next' }]);
    expect(body.tour.run_steps).toEqual([{ command: 'pnpm dev', source_path: 'package.json' }]);
    expect(body.tour.first_tasks).toEqual([
      { title: 'Split the router', why: 'a TODO says so', paths: ['src/c.ts'] },
    ]);
    expect(body.tour.architecture.diagram).toBe(DRAFT.architecture.diagram);
    expect(body.tour.meta).toMatchObject({
      indexed_sha: SHA,
      files_indexed: 3,
      index_status: 'full',
      model: defaultOnboarding.defaultModel,
      setup_sources: ['README.md', 'package.json'],
    });
    expect(Number.isNaN(Date.parse(body.tour.meta.generated_at))).toBe(false);

    // exactly one model call, no retries, on the registry-default model (AC-035, AC-036)
    const calls = llm.calls.filter((c) => c.method === 'completeStructured');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req).toMatchObject({ model: defaultOnboarding.defaultModel, maxRetries: 0 });
    // the prompt carries the index candidates and the clone's TODO line, inside untrusted blocks
    const prompt = (calls[0]!.req as { messages: { content: string }[] }).messages[1]!.content;
    expect(prompt).toContain('src/a.ts → src/b.ts → src/c.ts');
    expect(prompt).toContain('README.md:4: // TODO: split the router');
    expect(prompt).toContain('<untrusted');

    // NFR-06: the job row records model + dropped counts next to repo id
    const [job] = await jobsOf(repo.id);
    expect(job!.id).toBe(jobId);
    expect(job!.status).toBe('done');
    expect(job!.payload).toMatchObject({
      workspaceId,
      repoId: repo.id,
      model: defaultOnboarding.defaultModel,
      dropped: { critical_paths: 1, run_steps: 2, reading_path: 0, first_tasks: 0, diagram: 0 },
    });

    // GETs after the run still make no LLM / git call, and the one row is in the table (AC-027)
    const callsAfter = llm.calls.length;
    const clonesAfter = cloneSpy.mock.calls.length;
    await get(repo.id);
    expect(llm.calls).toHaveLength(callsAfter);
    expect(cloneSpy.mock.calls.length).toBe(clonesAfter);
    expect(await db().select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id))).toHaveLength(1);
    cloneSpy.mockRestore();
  });

  it('a failing model keeps the previous tour and reports llm_failed; a later success replaces the row (AC-027, AC-029, AC-031, NFR-07)', async () => {
    reset();
    const repo = await indexedRepo();
    expect((await post(repo.id)).statusCode).toBe(202);
    await app.container.jobs.onIdle();
    const first = (await get(repo.id)).json();
    expect(first.tour).not.toBeNull();
    const [rowBefore] = await db().select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id));

    llm.fail = true;
    llm.calls = [];
    expect((await post(repo.id)).statusCode).toBe(202); // the finished job does not block a new one
    await app.container.jobs.onIdle();

    const failed = (await get(repo.id)).json();
    expect(failed.generation).toMatchObject({ status: 'failed', error_code: 'llm_failed' });
    expect(failed.generation.error).toContain('provider exploded');
    expect(failed.tour).toEqual(first.tour); // previous tour untouched
    const [rowAfterFail] = await db().select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id));
    expect(rowAfterFail).toEqual(rowBefore);
    expect(llm.calls).toHaveLength(1); // exactly one attempt, no retry (AC-035)
    // the failed job still records the model it used
    const jobs = await jobsOf(repo.id);
    const failedJob = jobs.find((j) => j.status === 'failed')!;
    expect(failedJob.payload).toMatchObject({ model: defaultOnboarding.defaultModel });

    // recovery: the next generation replaces the tour
    llm.fail = false;
    llm.draft = DRAFT_V2;
    expect((await post(repo.id)).statusCode).toBe(202);
    await app.container.jobs.onIdle();
    const replaced = (await get(repo.id)).json();
    expect(replaced.generation.status).toBe('succeeded');
    expect(replaced.tour.architecture.summary).toBe('Second version.');
    expect(replaced.tour.architecture.diagram).toBeNull();
    expect(await db().select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id))).toHaveLength(1);
  });

  it('a draft that grounds to nothing fails with empty_result and stores no tour (AC-034)', async () => {
    reset();
    llm.draft = ALL_INVENTED;
    const repo = await indexedRepo();
    expect((await post(repo.id)).statusCode).toBe(202);
    await app.container.jobs.onIdle();

    const body = (await get(repo.id)).json();
    expect(body.tour).toBeNull();
    expect(body.generation).toMatchObject({ status: 'failed', error_code: 'empty_result' });
    expect(await db().select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id))).toEqual([]);
  });

  it('409 not_indexed for a repo without an index and for an indexed repo without a clone; nothing is enqueued (AC-023, EC-01)', async () => {
    reset();
    const unindexed = await insertRepo(db(), workspaceId, cloneRoot, FILES);
    const noIndex = await post(unindexed.id);
    expect(noIndex.statusCode).toBe(409);
    expect(noIndex.json().error.code).toBe('not_indexed');

    const zero = await indexedRepo({ filesIndexed: 0 });
    const zeroRes = await post(zero.id);
    expect(zeroRes.statusCode).toBe(409);
    expect(zeroRes.json().error.code).toBe('not_indexed');

    const noClone = await insertRepo(db(), workspaceId, cloneRoot); // no files -> no clone dir
    await db().insert(t.repoIndexState).values({
      repoId: noClone.id,
      lastIndexedSha: SHA,
      indexerVersion: 1,
      status: 'full',
      filesIndexed: 3,
    });
    const noCloneRes = await post(noClone.id);
    expect(noCloneRes.statusCode).toBe(409);
    expect(noCloneRes.json().error.code).toBe('not_indexed');

    for (const r of [unindexed, zero, noClone]) expect(await jobsOf(r.id)).toEqual([]);
    expect(llm.calls).toHaveLength(0);
    // GET on the unindexed repo still works and shows files_indexed 0 / null sha (the '' placeholder case)
    expect((await get(unindexed.id)).json().index).toMatchObject({ last_indexed_sha: null, files_indexed: 0 });
  });

  it("an index row holding the '' placeholder sha yields meta.indexed_sha null", async () => {
    reset();
    const repo = await indexedRepo({ sha: '' });
    expect((await post(repo.id)).statusCode).toBe(202);
    await app.container.jobs.onIdle();
    const body = (await get(repo.id)).json();
    expect(body.index.last_indexed_sha).toBeNull();
    expect(body.tour.meta.indexed_sha).toBeNull();
  });

  it('an old-shape row in the onboarding table reads as no tour, not a 500', async () => {
    reset();
    const repo = await indexedRepo();
    await db()
      .insert(t.onboarding)
      .values({ repoId: repo.id, json: { sections: [{ kind: 'architecture', title: 'T', body: 'b', links: [] }] } });
    const res = await get(repo.id);
    expect(res.statusCode).toBe(200);
    expect(res.json().tour).toBeNull();
  });

  it('a job left behind long ago reads as failed / interrupted and does not block a new generation (AC-033, EC-05)', async () => {
    reset();
    const repo = await indexedRepo();
    const old = new Date(Date.now() - 60 * 60_000);
    await db().insert(t.jobs).values({
      workspaceId,
      kind: 'onboarding.generate',
      payload: { workspaceId, repoId: repo.id },
      status: 'running',
      startedAt: old,
      scheduledAt: old,
    });
    expect((await get(repo.id)).json().generation).toMatchObject({
      status: 'failed',
      error: 'interrupted',
      error_code: 'interrupted',
    });
    expect((await post(repo.id)).statusCode).toBe(202);
    await app.container.jobs.onIdle();
    expect((await get(repo.id)).json().generation.status).toBe('succeeded');
  });

  it('404 for an unknown repo on GET and POST; 422 for a non-uuid id (AC-012)', async () => {
    reset();
    for (const res of [await get(UNKNOWN_REPO), await post(UNKNOWN_REPO)]) {
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('not_found');
    }
    expect((await get('not-a-uuid')).statusCode).toBe(422);
    expect(llm.calls).toHaveLength(0);
  });

  it('deleting the repo removes its tour: the next GET is 404 (EC-12)', async () => {
    reset();
    const repo = await indexedRepo();
    expect((await post(repo.id)).statusCode).toBe(202);
    await app.container.jobs.onIdle();
    expect((await get(repo.id)).json().tour).not.toBeNull();

    await db().delete(t.repos).where(eq(t.repos.id, repo.id));
    expect((await get(repo.id)).statusCode).toBe(404);
    expect(await db().select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id))).toEqual([]);
  });

  it('uses the workspace override of the onboarding feature model, provider and model id (AC-036)', async () => {
    reset();
    anthropic.calls = [];
    const put = await app.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { onboarding: { provider: 'anthropic', model: 'custom-onboarding-model' } } },
    });
    expect(put.statusCode).toBe(200);

    const repo = await indexedRepo();
    expect((await post(repo.id)).statusCode).toBe(202);
    await app.container.jobs.onIdle();

    expect(llm.calls).toHaveLength(0); // the default provider is not used
    const calls = anthropic.calls.filter((c) => c.method === 'completeStructured');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req).toMatchObject({ model: 'custom-onboarding-model', maxRetries: 0 });
    const body = (await get(repo.id)).json();
    expect(body.tour.meta.model).toBe('custom-onboarding-model');
    const [job] = await jobsOf(repo.id);
    expect(job!.payload).toMatchObject({ model: 'custom-onboarding-model' });
  });
});
