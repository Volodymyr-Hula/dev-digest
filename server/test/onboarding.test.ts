import { describe, it, expect, vi } from 'vitest';
import type {
  FeatureModelChoice,
  LLMProvider,
  OnboardingTour,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { OnboardingService } from '../src/modules/onboarding/service.js';
import type { OnboardingRepository, StoredTour } from '../src/modules/onboarding/repository.js';
import type {
  GenerationStats,
  OnboardingDeps,
  OnboardingTourDraft,
  SetupSource,
} from '../src/modules/onboarding/types.js';
import type { JobRow } from '../src/db/rows.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { AppError, ConfigError, NotFoundError } from '../src/platform/errors.js';

/**
 * OnboardingService with in-memory fakes (repository, repo-intel, setup reader,
 * jobs) and MockLLMProvider (`structuredBySchema.OnboardingTourDraft`).
 * Spec: AC-022, AC-023, AC-029, AC-031, AC-032, AC-034, AC-035, AC-036, AC-052,
 * AC-053, AC-071, AC-100, AC-104, EC-04, EC-17, NFR-01, NFR-06, NFR-07.
 */

const WS = 'ws-1';
const REPO = 'repo-1';
const NOW = new Date('2026-12-06T12:00:00Z');
const SHA = 'abc1234def';
const INDEXED = ['src/a.ts', 'src/b.ts', 'src/c.ts'];
const PKG = JSON.stringify({ scripts: { dev: 'next dev' } });

const DRAFT: OnboardingTourDraft = {
  architecture: { summary: 'A small API with a web client.', diagram: 'flowchart LR\n  A --> B' },
  critical_paths: [
    { path: 'src/a.ts', reason: 'entry point' },
    { path: 'src/ghost.ts', reason: 'invented' },
  ],
  run_steps: [
    { command: 'pnpm install', source_path: 'README.md' },
    { command: 'pnpm dev', source_path: 'package.json' },
    { command: 'pnpm nope', source_path: 'package.json' },
  ],
  reading_path: [{ path: 'src/b.ts', reason: 'next' }],
  first_tasks: [{ title: 'Fix the TODO', why: 'small', paths: ['src/c.ts'] }],
};

// ---- fakes -----------------------------------------------------------------

function makeRepo(init: { repo?: { id: string; owner: string; name: string } | null; tour?: StoredTour; job?: JobRow } = {}) {
  const state = {
    repo: init.repo === null ? undefined : (init.repo ?? { id: REPO, owner: 'acme', name: 'web' }),
    tour: init.tour,
    job: init.job,
    upserts: [] as { repoId: string; json: OnboardingTour; generatedAt: Date }[],
    stats: [] as { jobId: string; stats: GenerationStats }[],
  };
  const repo = {
    getRepo: async (ws: string, id: string) => (ws === WS && id === REPO ? state.repo : undefined),
    getTour: async () => state.tour,
    latestGenerationJob: async () => state.job,
    upsertTour: async (repoId: string, json: OnboardingTour, generatedAt: Date) => {
      state.upserts.push({ repoId, json, generatedAt });
    },
    recordJobStats: async (jobId: string, stats: GenerationStats) => {
      state.stats.push({ jobId, stats });
    },
  };
  return { state, repo: repo as unknown as OnboardingRepository };
}

function makeJob(over: Partial<JobRow> = {}): JobRow {
  return {
    id: 'job-old',
    workspaceId: WS,
    kind: 'onboarding.generate',
    payload: { workspaceId: WS, repoId: REPO },
    status: 'running',
    attempts: 0,
    scheduledAt: new Date(NOW.getTime() - 10_000),
    startedAt: new Date(NOW.getTime() - 5_000),
    finishedAt: null,
    error: null,
    ...over,
  };
}

interface Opts {
  repo?: ReturnType<typeof makeRepo>;
  filesIndexed?: number;
  lastIndexedSha?: string;
  cloned?: boolean;
  sources?: SetupSource[];
  llm?: LLMProvider;
  choice?: FeatureModelChoice;
  docs?: { path: string; tokens: number; content: string }[];
  clock?: () => Date;
  llmFactory?: OnboardingDeps['llm'];
}

class FailingLLM extends MockLLMProvider {
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    throw new Error('provider exploded');
  }
}

const mockLlm = (draft: OnboardingTourDraft = DRAFT) =>
  new MockLLMProvider('openai', { structuredBySchema: { OnboardingTourDraft: draft } });

function build(o: Opts = {}) {
  const repo = o.repo ?? makeRepo();
  const llm = o.llm ?? mockLlm();
  const choice = o.choice ?? { provider: 'openai', model: 'model-from-settings' };
  const docs = o.docs ?? [];
  const calls = {
    resolveModel: [] as string[],
    llmFor: [] as string[],
    enqueue: [] as { ws: string; kind: string; payload: unknown; opts: unknown }[],
    head: [] as { text: string; max: number }[],
    isCloned: 0,
    discover: 0,
    getIndexState: 0,
    topFiles: [] as number[],
  };
  const handlers = new Map<string, (payload: unknown, ctx: { jobId: string }) => Promise<void>>();
  const sources = o.sources ?? [
    { path: 'package.json', content: PKG },
    { path: 'README.md', content: '# Web\n// TODO: split the router\n' },
  ];
  const deps: OnboardingDeps = {
    repo: repo.repo,
    repoIntel: {
      getIndexState: async () => {
        calls.getIndexState += 1;
        return {
          repoId: REPO,
          status: 'full',
          filesIndexed: o.filesIndexed ?? INDEXED.length,
          filesSkipped: 0,
          durationMs: 1,
          lastIndexedSha: o.lastIndexedSha ?? SHA,
          indexerVersion: 1,
          updatedAt: NOW,
          degraded: false,
        } as never;
      },
      getTopFilesByRank: async (_id: string, n: number) => {
        calls.topFiles.push(n);
        return n === 20 ? ['src/a.ts', 'src/b.ts'] : INDEXED;
      },
      getCriticalPaths: async () => [['src/a.ts', 'src/b.ts', 'src/c.ts']],
      getFileRank: async (_id: string, paths: string[]) =>
        paths.filter((p) => INDEXED.includes(p)).map((path) => ({ path, percentile: 50 })),
    },
    projectDocs: {
      list: async () => ({
        docs: docs.map((d) => ({ path: d.path, type: 'doc', tokens: d.tokens })),
        globs: [],
        truncated: false,
      }),
      content: async (_ws: string, _id: string, path: string) => {
        const d = docs.find((x) => x.path === path);
        if (!d) throw new NotFoundError('no doc');
        return { path, content: d.content } as never;
      },
    } as OnboardingDeps['projectDocs'],
    clonePathFor: (r) => `/clones/${r.owner}/${r.name}`,
    tokenizer: {
      count: () => 100,
      head: (text, max) => {
        calls.head.push({ text, max });
        return `HEAD(${max}):${text.slice(0, 8)}`;
      },
    },
    llm:
      o.llmFactory ??
      (async (provider) => {
        calls.llmFor.push(provider);
        return llm;
      }),
    resolveModel: async (ws) => {
      calls.resolveModel.push(ws);
      return choice;
    },
    jobs: {
      enqueue: async (ws, kind, payload, opts) => {
        calls.enqueue.push({ ws, kind, payload, opts });
        return { id: 'job-new', done: Promise.resolve() };
      },
      register: (kind, handler) => {
        handlers.set(kind, handler);
      },
    },
    setup: {
      isCloned: async () => {
        calls.isCloned += 1;
        return o.cloned ?? true;
      },
      discover: async () => {
        calls.discover += 1;
        return sources;
      },
    },
    now: o.clock ?? (() => NOW),
  };
  const service = new OnboardingService(deps);
  service.registerJobHandler();
  const runJob = () => handlers.get('onboarding.generate')!({ workspaceId: WS, repoId: REPO }, { jobId: 'job-new' });
  return { service, repo, llm, calls, handlers, runJob };
}

const completeCalls = (llm: LLMProvider) =>
  (llm as MockLLMProvider).calls.filter((c) => c.method === 'completeStructured');

const userPrompt = (llm: LLMProvider) =>
  (completeCalls(llm)[0]!.req as { messages: { role: string; content: string }[] }).messages.find(
    (m) => m.role === 'user',
  )!.content;

// ---- generate: start -------------------------------------------------------

describe('startGeneration', () => {
  it('enqueues one job (no retries, 180 s timeout) and returns its id (AC-021, AC-035, NFR-02)', async () => {
    const t = build();
    const res = await t.service.startGeneration(WS, REPO);
    expect(res).toEqual({ jobId: 'job-new' });
    expect(t.calls.enqueue).toEqual([
      {
        ws: WS,
        kind: 'onboarding.generate',
        payload: { workspaceId: WS, repoId: REPO },
        opts: { retries: 0, timeoutMs: 180_000 },
      },
    ]);
    expect(completeCalls(t.llm)).toHaveLength(0); // start never calls the model
  });

  it.each(['queued', 'running'] as const)('409 generation_active while a %s job exists (AC-022)', async (status) => {
    const t = build({ repo: makeRepo({ job: makeJob({ status }) }) });
    const err = await t.service.startGeneration(WS, REPO).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: 'generation_active', statusCode: 409 });
    expect(t.calls.enqueue).toHaveLength(0);
  });

  it('a failed, done or interrupted (stale) previous job does not block a new one', async () => {
    for (const job of [
      makeJob({ status: 'failed', error: 'boom' }),
      makeJob({ status: 'done', finishedAt: NOW }),
      makeJob({ status: 'running', startedAt: new Date(NOW.getTime() - 30 * 60_000) }),
    ]) {
      const t = build({ repo: makeRepo({ job }) });
      await expect(t.service.startGeneration(WS, REPO)).resolves.toEqual({ jobId: 'job-new' });
    }
  });

  it('two in-process starts for one repo: one 202, one 409 generation_active (EC-04)', async () => {
    const t = build();
    const results = await Promise.allSettled([t.service.startGeneration(WS, REPO), t.service.startGeneration(WS, REPO)]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: 'generation_active', statusCode: 409 });
    expect(t.calls.enqueue).toHaveLength(1);
  });

  it('a start after a finished start works again (the in-process guard is released)', async () => {
    const t = build();
    await t.service.startGeneration(WS, REPO);
    await expect(t.service.startGeneration(WS, REPO)).resolves.toEqual({ jobId: 'job-new' });
    expect(t.calls.enqueue).toHaveLength(2);
  });

  it('409 not_indexed when files_indexed is 0 (AC-023, EC-01)', async () => {
    const t = build({ filesIndexed: 0 });
    const err = await t.service.startGeneration(WS, REPO).catch((e) => e);
    expect(err).toMatchObject({ code: 'not_indexed', statusCode: 409 });
    expect(t.calls.enqueue).toHaveLength(0);
  });

  it('409 not_indexed when the repo is not cloned on disk (AC-023)', async () => {
    const t = build({ cloned: false });
    const err = await t.service.startGeneration(WS, REPO).catch((e) => e);
    expect(err).toMatchObject({ code: 'not_indexed', statusCode: 409 });
    expect(t.calls.enqueue).toHaveLength(0);
  });

  it('404 for an unknown repo or one of another workspace (AC-012)', async () => {
    const t = build({ repo: makeRepo({ repo: null }) });
    await expect(t.service.startGeneration(WS, REPO)).rejects.toBeInstanceOf(NotFoundError);
    const other = build();
    await expect(other.service.startGeneration('other-ws', REPO)).rejects.toBeInstanceOf(NotFoundError);
    expect(t.calls.enqueue).toHaveLength(0);
  });

  it('a failed start (not_indexed) releases the in-process guard', async () => {
    const t = build({ cloned: false });
    await t.service.startGeneration(WS, REPO).catch(() => {});
    const err = await t.service.startGeneration(WS, REPO).catch((e) => e);
    expect(err).toMatchObject({ code: 'not_indexed' }); // not generation_active
  });
});

// ---- generate: job body ----------------------------------------------------

describe('job run — success path', () => {
  it('calls the model once with maxRetries 0 and the model resolved for the onboarding feature (AC-035, AC-036)', async () => {
    const t = build({ choice: { provider: 'anthropic', model: 'custom-model-x' } });
    await t.runJob();

    expect(t.calls.resolveModel).toEqual([WS]);
    expect(t.calls.llmFor).toEqual(['anthropic']);
    const calls = completeCalls(t.llm);
    expect(calls).toHaveLength(1);
    expect((t.llm as MockLLMProvider).calls).toHaveLength(1); // no other LLM method either
    const req = calls[0]!.req as { model: string; maxRetries: number; schemaName: string };
    expect(req).toMatchObject({ model: 'custom-model-x', maxRetries: 0, schemaName: 'OnboardingTourDraft' });
  });

  it('stores one grounded tour with meta, and records model + dropped counts on the job (AC-027, AC-052, AC-062, AC-063, NFR-06)', async () => {
    const t = build({ choice: { provider: 'openai', model: 'custom-model-x' } });
    await t.runJob();

    expect(t.repo.state.upserts).toHaveLength(1);
    const { repoId, json, generatedAt } = t.repo.state.upserts[0]!;
    expect(repoId).toBe(REPO);
    expect(generatedAt).toEqual(NOW);
    expect(json.critical_paths).toEqual([{ path: 'src/a.ts', reason: 'entry point' }]);
    expect(json.reading_path).toEqual([{ path: 'src/b.ts', reason: 'next' }]);
    expect(json.run_steps.map((s) => s.command)).toEqual(['pnpm install', 'pnpm dev']);
    expect(json.first_tasks).toEqual([{ title: 'Fix the TODO', why: 'small', paths: ['src/c.ts'] }]);
    expect(json.architecture.diagram).toBe('flowchart LR\n  A --> B');
    expect(json.meta).toEqual({
      indexed_sha: SHA,
      files_indexed: 3,
      index_status: 'full',
      model: 'custom-model-x',
      generated_at: NOW.toISOString(),
      setup_sources: ['package.json', 'README.md'],
    });

    expect(t.repo.state.stats).toEqual([
      {
        jobId: 'job-new',
        stats: {
          model: 'custom-model-x',
          setup_sources: 2,
          dropped: { critical_paths: 1, run_steps: 1, reading_path: 0, first_tasks: 0, diagram: 0 },
        },
      },
    ]);
  });

  it("stores indexed_sha null when the index row still holds the '' placeholder", async () => {
    const t = build({ lastIndexedSha: '' });
    await t.runJob();
    expect(t.repo.state.upserts[0]!.json.meta.indexed_sha).toBeNull();
  });

  it('puts top files, chains, low-rank files, TODO lines and setup files into the prompt, all in untrusted blocks (AC-053, AC-071, AC-100)', async () => {
    const t = build();
    await t.runJob();
    const prompt = userPrompt(t.llm);
    expect(prompt).toContain('src/a.ts → src/b.ts → src/c.ts');
    expect(prompt).toContain('README.md:2: // TODO: split the router');
    expect(prompt).toContain('"scripts"');
    const outside = prompt.replace(/<untrusted [^>]*>[\s\S]*?<\/untrusted>/g, '');
    for (const mark of ['src/a.ts', 'split the router', '"scripts"']) {
      expect(outside, mark).not.toContain(mark);
    }
    const system = (completeCalls(t.llm)[0]!.req as { messages: { role: string; content: string }[] }).messages[0]!;
    expect(system.role).toBe('system');
    expect(system.content).not.toContain('{{');
  });

  it('adds docs in path order within 16 000 tokens and cuts the last one that does not fit (AC-104)', async () => {
    const t = build({
      sources: [{ path: 'README.md', content: 'ROOT README BODY' }],
      docs: [
        { path: 'docs/a.md', tokens: 10_000, content: 'A-DOC-BODY' },
        { path: 'docs/b.md', tokens: 10_000, content: 'B-DOC-BODY' },
        { path: 'docs/c.md', tokens: 50, content: 'C-DOC-BODY-NEVER' },
      ],
    });
    await t.runJob();
    const prompt = userPrompt(t.llm);
    // README (100 tokens by the fake counter) + a (10 000) fit; b gets the remaining 5 900; c is not reached.
    expect(prompt).toContain('A-DOC-BODY');
    expect(prompt).toContain('ROOT README BODY');
    expect(prompt).toContain('HEAD(5900):B-DOC-BO');
    expect(prompt).not.toContain('C-DOC-BODY-NEVER');
    expect(prompt.indexOf('ROOT README BODY')).toBeLessThan(prompt.indexOf('A-DOC-BODY'));
    expect(t.calls.head).toEqual([{ text: 'B-DOC-BODY', max: 5900 }]);
  });
});

describe('job run — failure paths keep the stored tour (AC-029, NFR-07)', () => {
  const OLD: StoredTour = { json: { marker: 'previous tour' }, generatedAt: new Date('2026-01-01T00:00:00Z') };

  it('a rejecting model fails with llm_failed, calls it once, never upserts (AC-029, AC-031, AC-035)', async () => {
    const llm = new FailingLLM('openai');
    const t = build({ llm, repo: makeRepo({ tour: OLD }) });
    await expect(t.runJob()).rejects.toThrow(/^Model call failed: provider exploded/);
    expect(completeCalls(llm)).toHaveLength(1);
    expect(t.repo.state.upserts).toEqual([]);
    expect(t.repo.state.tour).toBe(OLD);
    // the model id is still recorded on the failed job
    expect(t.repo.state.stats[0]!.stats.model).toBe('model-from-settings');
  });

  it('missing provider credentials (llm() rejects) is also llm_failed and names the cause (AC-031, EC-17)', async () => {
    const t = build({
      llmFactory: async () => {
        throw new ConfigError('OPENROUTER_API_KEY is not configured');
      },
    });
    await expect(t.runJob()).rejects.toThrow(/^Model call failed: OPENROUTER_API_KEY is not configured/);
    expect(t.repo.state.upserts).toEqual([]);
  });

  it('output that does not match the draft schema is llm_failed (AC-031)', async () => {
    const bad = new MockLLMProvider('openai', {
      structuredBySchema: { OnboardingTourDraft: { architecture: 'nope' } as never },
    });
    const t = build({ llm: bad });
    await expect(t.runJob()).rejects.toThrow(/^Model call failed:/);
    expect(t.repo.state.upserts).toEqual([]);
  });

  it('every section empty after grounding fails with empty_result and writes nothing (AC-034, EC-06)', async () => {
    const allInvented: OnboardingTourDraft = {
      architecture: { summary: '', diagram: null },
      critical_paths: [{ path: 'ghost.ts', reason: 'x' }],
      run_steps: [{ command: 'make', source_path: 'Makefile' }],
      reading_path: [{ path: '../etc/passwd', reason: 'x' }],
      first_tasks: [{ title: 't', why: 'w', paths: ['ghost.ts'] }],
    };
    const t = build({ llm: mockLlm(allInvented), repo: makeRepo({ tour: OLD }) });
    await expect(t.runJob()).rejects.toThrow(/^Nothing in the generated tour could be grounded/);
    expect(t.repo.state.upserts).toEqual([]);
    expect(t.repo.state.stats[0]!.stats.dropped).toMatchObject({ critical_paths: 1, run_steps: 1, reading_path: 1, first_tasks: 1 });
  });

  /** A model whose call "takes" `ms` of the fake clock. */
  const slowLlm = (advance: (ms: number) => void, ms: number) =>
    new (class extends MockLLMProvider {
      override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
        advance(ms);
        return super.completeStructured(req);
      }
    })('openai', { structuredBySchema: { OnboardingTourDraft: DRAFT } });

  it('a run that finishes after the 180 s deadline fails as a timeout and does not overwrite the tour (AC-032)', async () => {
    let current = NOW;
    const llm = slowLlm((ms) => (current = new Date(current.getTime() + ms)), 181_000);
    const t = build({ llm, clock: () => current, repo: makeRepo({ tour: OLD }) });
    const err = await t.runJob().catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/^Operation timed out/);
    expect(t.repo.state.upserts).toEqual([]);
    expect(t.repo.state.tour).toBe(OLD);
  });

  it('a run inside the deadline writes (the deadline guard does not fire early)', async () => {
    let current = NOW;
    const llm = slowLlm((ms) => (current = new Date(current.getTime() + ms)), 170_000);
    const t = build({ llm, clock: () => current });
    await t.runJob();
    expect(t.repo.state.upserts).toHaveLength(1);
  });

  it('files_indexed 0 or no clone at run time fails with not_indexed before any model call (AC-023)', async () => {
    const noIndex = build({ filesIndexed: 0 });
    await expect(noIndex.runJob()).rejects.toThrow(/^Repo is not indexed/);
    expect(completeCalls(noIndex.llm)).toHaveLength(0);

    const noClone = build({ cloned: false });
    await expect(noClone.runJob()).rejects.toThrow(/^Repo is not indexed/);
    expect(completeCalls(noClone.llm)).toHaveLength(0);
    expect(noClone.repo.state.upserts).toEqual([]);
  });
});

// ---- get -------------------------------------------------------------------

describe('get (C-01, NFR-01)', () => {
  const STORED: OnboardingTour = {
    architecture: { summary: 's', diagram: null },
    critical_paths: [{ path: 'src/a.ts', reason: 'r' }],
    run_steps: [],
    reading_path: [],
    first_tasks: [],
    meta: {
      indexed_sha: SHA,
      files_indexed: 3,
      index_status: 'full',
      model: 'm',
      generated_at: NOW.toISOString(),
      setup_sources: [],
    },
  };

  it('returns the stored tour, the latest job state and the index state — from the database only', async () => {
    const t = build({
      repo: makeRepo({
        tour: { json: STORED, generatedAt: NOW },
        job: makeJob({ status: 'done', startedAt: new Date(NOW.getTime() - 9000), finishedAt: NOW }),
      }),
    });
    const res = await t.service.get(WS, REPO);
    expect(res.tour).toEqual(STORED);
    expect(res.generation).toEqual({
      status: 'succeeded',
      error_code: null,
      error: null,
      started_at: new Date(NOW.getTime() - 9000).toISOString(),
      finished_at: NOW.toISOString(),
    });
    expect(res.index).toEqual({ last_indexed_sha: SHA, files_indexed: 3, status: 'full' });
    // NFR-01: no model, no clone read, no enqueue
    expect(completeCalls(t.llm)).toHaveLength(0);
    expect(t.calls.llmFor).toEqual([]);
    expect(t.calls.resolveModel).toEqual([]);
    expect(t.calls.isCloned + t.calls.discover).toBe(0);
    expect(t.calls.enqueue).toEqual([]);
  });

  it('returns tour null and generation null for a repo that was never generated', async () => {
    const res = await build().service.get(WS, REPO);
    expect(res.tour).toBeNull();
    expect(res.generation).toBeNull();
  });

  it('reads a stored row of an old or foreign shape as "no tour" instead of failing', async () => {
    const old = { sections: [{ kind: 'architecture', title: 'T', body: 'b', links: [] }] };
    const t = build({ repo: makeRepo({ tour: { json: old, generatedAt: NOW } }) });
    const res = await t.service.get(WS, REPO);
    expect(res.tour).toBeNull();

    const tooLong = { ...STORED, architecture: { summary: 'x'.repeat(1600), diagram: null } };
    const t2 = build({ repo: makeRepo({ tour: { json: tooLong, generatedAt: NOW } }) });
    expect((await t2.service.get(WS, REPO)).tour).toBeNull();
  });

  it("reports last_indexed_sha null for the '' placeholder and files_indexed 0", async () => {
    const t = build({ lastIndexedSha: '', filesIndexed: 0 });
    const res = await t.service.get(WS, REPO);
    expect(res.index).toEqual({ last_indexed_sha: null, files_indexed: 0, status: 'full' });
  });

  it('reports a failed job with its error code, and a stale running job as interrupted (AC-033)', async () => {
    const failed = build({
      repo: makeRepo({
        job: makeJob({ status: 'failed', error: 'Model call failed: boom', finishedAt: NOW }),
      }),
    });
    expect((await failed.service.get(WS, REPO)).generation).toMatchObject({
      status: 'failed',
      error_code: 'llm_failed',
      error: 'Model call failed: boom',
    });

    const stale = build({
      repo: makeRepo({ job: makeJob({ status: 'running', startedAt: new Date(NOW.getTime() - 20 * 60_000) }) }),
    });
    expect((await stale.service.get(WS, REPO)).generation).toMatchObject({
      status: 'failed',
      error_code: 'interrupted',
    });
  });

  it('404 for an unknown repo (AC-012)', async () => {
    const t = build({ repo: makeRepo({ repo: null }) });
    await expect(t.service.get(WS, REPO)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('registerJobHandler', () => {
  it('registers the handler under the onboarding.generate kind', () => {
    const t = build();
    expect([...t.handlers.keys()]).toEqual(['onboarding.generate']);
  });

  it('the registered handler runs a generation and a bookkeeping failure does not mask the result', async () => {
    const t = build();
    vi.spyOn(t.repo.repo, 'recordJobStats').mockRejectedValue(new Error('db down'));
    await expect(t.runJob()).resolves.toBeUndefined();
    expect(t.repo.state.upserts).toHaveLength(1);
  });
});
