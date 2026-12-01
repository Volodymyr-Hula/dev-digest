/**
 * Blast radius — GET /pulls/:id/blast and GET /pulls/:id/prior-prs on real Postgres
 * (spec: specs/blast-radius.md T-008; FR-012, FR-019, FR-020, FR-022, FR-023, FR-026, SC-001, SC-006).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { BlastRadius, PriorPrsResponse, type PathPulls } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { ConfigError } from '../src/platform/errors.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import type { BlastResult, RepoIntel } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv);

const RATELIMIT = 'src/middleware/ratelimit.ts';
const WINDOW = 'src/middleware/window.ts';
const WEBHOOKS = 'src/api/public/webhooks.ts';
const RESET_BUCKETS = 'src/jobs/reset-buckets.ts';
const PUBLIC_INDEX = 'src/api/public/index.ts';

/** A realistic facade result: two changed symbols, three callers, facts for two caller files. */
function blastResult(over: Partial<BlastResult> = {}): BlastResult {
  return {
    changedSymbols: [
      { file: RATELIMIT, name: 'rateLimit', kind: 'function' },
      { file: WINDOW, name: 'parseWindow', kind: 'function' },
    ],
    callers: [
      { file: RESET_BUCKETS, symbol: 'resetBuckets', viaSymbol: 'rateLimit', viaFile: RATELIMIT, line: 12, rank: 0.1 },
      { file: WEBHOOKS, symbol: 'handleWebhook', viaSymbol: 'rateLimit', viaFile: RATELIMIT, line: 24, rank: 0.2 },
      { file: PUBLIC_INDEX, symbol: 'mountPublic', viaSymbol: 'parseWindow', viaFile: WINDOW, line: 8, rank: 0.05 },
    ],
    impactedEndpoints: ['POST /webhooks/stripe', 'GET /public/status'],
    factsByFile: {
      [WEBHOOKS]: { endpoints: ['POST /webhooks/stripe'], crons: [] },
      [RESET_BUCKETS]: { endpoints: [], crons: ['0 * * * *'] },
      [PUBLIC_INDEX]: { endpoints: ['GET /public/status'], crons: [] },
    },
    source: 'persistent',
    indexStatus: 'full',
    ...over,
  };
}

/** A RepoIntel whose only used method is `getBlastRadius`; any other call fails loudly. */
function repoIntelReturning(result: BlastResult | (() => unknown)) {
  const getBlastRadius = vi.fn(async () => (typeof result === 'function' ? result() : result));
  const stub = new Proxy({ getBlastRadius } as Record<string, unknown>, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (prop === 'then') return undefined;
      throw new Error(`unexpected RepoIntel.${String(prop)} call during a blast request`);
    },
  }) as unknown as RepoIntel;
  return { repoIntel: stub, getBlastRadius };
}

d('blast radius routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const db = () => pg.handle.db;

  function appWith(
    over: { llm?: MockLLMProvider; repoIntel?: RepoIntel; github?: MockGitHubClient } = {},
  ) {
    const llm = over.llm ?? new MockLLMProvider('openai');
    return buildApp({
      config: config(),
      db: db(),
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        github: over.github ?? new MockGitHubClient({ pulls: [] }),
        llm: { openai: llm, openrouter: llm },
        ...(over.repoIntel ? { repoIntel: over.repoIntel } : {}),
      },
    });
  }

  /** A PR (own repo, own head sha so no cache is shared) changing `paths`. */
  async function setupPr(paths: string[] = [RATELIMIT, WINDOW], number = 1) {
    const name = `blast-${seq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number,
        title: 'Blast fixture',
        author: 'marisa.koch',
        branch: 'feat/blast',
        base: 'main',
        headSha: `sha-${name}`,
        additions: 0,
        deletions: 0,
        filesCount: paths.length,
        status: 'needs_review',
      })
      .returning();
    await db()
      .insert(t.prFiles)
      .values(paths.map((path) => ({ prId: pr!.id, path, additions: 1, deletions: 0, patch: null })));
    return pr!;
  }

  type App = Awaited<ReturnType<typeof appWith>>;
  const get = async (app: App, prId: string, route: 'blast' | 'prior-prs') => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/${route}` });
    return { res, body: res.json() };
  };

  it('200 with a valid BlastRadius: callers grouped under their symbol, endpoints and crons separate, facade called once with the PR paths (FR-012, FR-013-FR-017)', async () => {
    const { repoIntel, getBlastRadius } = repoIntelReturning(blastResult());
    const app = await appWith({ repoIntel });
    const pr = await setupPr([RATELIMIT, WINDOW]);

    const { res, body } = await get(app, pr.id, 'blast');
    expect(res.statusCode).toBe(200);
    expect(BlastRadius.safeParse(body).success).toBe(true);
    const blast = body as BlastRadius;

    expect(getBlastRadius).toHaveBeenCalledTimes(1);
    const [repoIdArg, pathsArg] = getBlastRadius.mock.calls[0] as unknown as [string, string[]];
    expect(repoIdArg).toBe(pr.repoId);
    expect([...pathsArg].sort()).toEqual([RATELIMIT, WINDOW].sort());

    // rateLimit has the highest-ranked caller (0.2) so it comes first.
    expect(blast.downstream.map((x) => x.symbol)).toEqual(['rateLimit', 'parseWindow']);
    const [rate, win] = blast.downstream;
    expect(rate!.callers.map((c) => `${c.file}:${c.line}`)).toEqual([`${WEBHOOKS}:24`, `${RESET_BUCKETS}:12`]);
    expect(rate!.endpoints_affected).toEqual(['POST /webhooks/stripe']);
    expect(rate!.crons_affected).toEqual(['0 * * * *']);
    expect(win!.callers.map((c) => `${c.file}:${c.line}`)).toEqual([`${PUBLIC_INDEX}:8`]);
    expect(win!.endpoints_affected).toEqual(['GET /public/status']);
    expect(win!.crons_affected).toEqual([]);
    // Per-caller facts come from the caller's own file; keys are omitted when empty.
    const [webhooksCaller, resetCaller] = rate!.callers;
    expect(webhooksCaller).toMatchObject({ file: WEBHOOKS, endpoints: ['POST /webhooks/stripe'] });
    expect(webhooksCaller).not.toHaveProperty('crons');
    expect(resetCaller).toMatchObject({ file: RESET_BUCKETS, crons: ['0 * * * *'] });
    expect(resetCaller).not.toHaveProperty('endpoints');

    expect(blast.counts).toEqual({ symbols: 2, callers: 3, endpoints: 2, crons: 1 });
    expect(blast.changed_symbols.map((s) => s.name).sort()).toEqual(['parseWindow', 'rateLimit']);
    expect(blast.degraded).toBeUndefined();
    await app.close();
  });

  it('passes degraded: true and reason index_partial through unchanged (FR-019)', async () => {
    const { repoIntel } = repoIntelReturning(blastResult({ degraded: true, reason: 'index_partial', indexStatus: 'partial' }));
    const app = await appWith({ repoIntel });
    const pr = await setupPr();

    const { res, body } = await get(app, pr.id, 'blast');
    expect(res.statusCode).toBe(200);
    expect(BlastRadius.safeParse(body).success).toBe(true);
    expect(body.degraded).toBe(true);
    expect(body.reason).toBe('index_partial');
    // Partial index still serves its data.
    expect(body.counts.callers).toBe(3);
    await app.close();
  });

  it('an unknown PR id → 404 not_found, no facade call; a non-uuid → 422 (FR-012, SC-006)', async () => {
    const { repoIntel, getBlastRadius } = repoIntelReturning(blastResult());
    const app = await appWith({ repoIntel });

    const unknown = await get(app, '00000000-0000-4000-8000-000000000000', 'blast');
    expect(unknown.res.statusCode).toBe(404);
    expect(unknown.body.error.code).toBe('not_found');
    expect(getBlastRadius).not.toHaveBeenCalled();

    const bad = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/blast' });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('validation_error');
    await app.close();
  });

  it('a facade result that breaks the BlastRadius contract is a 500 internal_error, never a 200 or a 422 (FR-020)', async () => {
    // A non-integer caller line cannot satisfy BlastCaller.line (z.number().int()).
    const broken = blastResult({
      callers: [
        { file: WEBHOOKS, symbol: 'handleWebhook', viaSymbol: 'rateLimit', viaFile: RATELIMIT, line: 1.5, rank: 0.2 },
      ],
    });
    const { repoIntel } = repoIntelReturning(broken);
    const app = await appWith({ repoIntel });
    const pr = await setupPr();

    const { res, body } = await get(app, pr.id, 'blast');
    expect(res.statusCode).toBe(500);
    expect(body.error.code).toBe('internal_error');
    expect(body.downstream).toBeUndefined();
    await app.close();
  });

  it('never calls an LLM: the provider records zero calls and agent_runs is untouched (FR-022)', async () => {
    const llm = new MockLLMProvider('openai');
    const { repoIntel } = repoIntelReturning(blastResult());
    const app = await appWith({ llm, repoIntel });
    const pr = await setupPr();
    const before = (await db().select().from(t.agentRuns)).length;

    expect((await get(app, pr.id, 'blast')).res.statusCode).toBe(200);
    expect(llm.calls).toHaveLength(0);
    expect((await db().select().from(t.agentRuns)).length).toBe(before);
    await app.close();
  });

  it('seeded PR #482 on the real facade and persistent index: ≥2 callers, ≥1 endpoint, ≥1 cron, no caller in its symbol\'s declaring file (SC-001, FR-008, FR-045)', async () => {
    const llm = new MockLLMProvider('openai');
    const app = await appWith({ llm });
    const [seeded] = await db().select().from(t.pullRequests).where(eq(t.pullRequests.number, 482));

    const { res, body } = await get(app, seeded!.id, 'blast');
    expect(res.statusCode).toBe(200);
    expect(BlastRadius.safeParse(body).success).toBe(true);
    const blast = body as BlastRadius;

    expect(blast.degraded).not.toBe(true);
    expect(blast.reason).toBeUndefined();
    expect(blast.counts!.callers).toBeGreaterThanOrEqual(2);
    expect(blast.counts!.endpoints).toBeGreaterThanOrEqual(1);
    expect(blast.counts!.crons).toBeGreaterThanOrEqual(1);

    const rate = blast.downstream.find((x) => x.symbol === 'rateLimit');
    expect(rate).toBeDefined();
    expect(rate!.file).toBe(RATELIMIT);
    const callerSites = rate!.callers.map((c) => `${c.file}:${c.line}`);
    expect(callerSites).toEqual(expect.arrayContaining([`${WEBHOOKS}:24`, `${RESET_BUCKETS}:12`]));
    // The seed also holds a same-file reference (ratelimit.ts:90); it must not surface as a caller.
    expect(rate!.callers.some((c) => c.file === RATELIMIT)).toBe(false);
    expect(rate!.endpoints_affected).toEqual(expect.arrayContaining(['POST /webhooks/stripe', 'GET /public/status']));
    expect(rate!.crons_affected).toEqual(['0 * * * *']);
    // Per-caller facts: each caller carries only what reaches it; empty lists are omitted.
    const webhooks = rate!.callers.find((c) => c.file === WEBHOOKS)!;
    expect(webhooks.endpoints).toEqual(['POST /webhooks/stripe']);
    expect(webhooks).not.toHaveProperty('crons');
    // reset-buckets has its own cron and inherits the public routes file's endpoint (importer hop).
    const reset = rate!.callers.find((c) => c.file === RESET_BUCKETS)!;
    expect(reset.endpoints).toEqual(['GET /public/status']);
    expect(reset.crons).toEqual(['0 * * * *']);
    expect(llm.calls).toHaveLength(0);
    await app.close();
  });

  describe('prior PRs', () => {
    const pathPulls: PathPulls[] = [
      {
        path: 'src/a.ts',
        pulls: [
          { number: 102, title: 'Fix cache invalidation', author: 'dev.sam', merged_at: '2026-05-10T09:00:00Z' },
          { number: 7, title: 'This very PR (merged later)', author: 'marisa.koch', merged_at: '2026-06-01T00:00:00Z' },
          { number: 103, title: 'WIP: closed unmerged', author: 'dev.sam', merged_at: null },
          { number: 101, title: 'Refactor request pipeline', author: 'marisa.koch', merged_at: '2026-05-20T10:00:00Z' },
        ],
      },
      {
        path: 'src/b.ts',
        pulls: [{ number: 101, title: 'Refactor request pipeline', author: 'marisa.koch', merged_at: '2026-05-20T10:00:00Z' }],
      },
    ];

    it('200 with the merged PRs newest first, one item per PR with the union of paths, own PR and unmerged PRs excluded (FR-023, FR-024)', async () => {
      const github = new MockGitHubClient({ pathPulls });
      const app = await appWith({ github });
      const pr = await setupPr(['src/a.ts', 'src/b.ts'], 7);

      const { res, body } = await get(app, pr.id, 'prior-prs');
      expect(res.statusCode).toBe(200);
      expect(PriorPrsResponse.safeParse(body).success).toBe(true);
      expect(body.degraded).toBeUndefined();

      const items = (body as PriorPrsResponse).history;
      expect(items.map((i) => i.pr_number)).toEqual([101, 102]);
      expect(items[0]).toMatchObject({
        title: 'Refactor request pipeline',
        author: 'marisa.koch',
        merged_at: '2026-05-20T10:00:00Z',
        notes: '',
      });
      expect([...items[0]!.files_overlap].sort()).toEqual(['src/a.ts', 'src/b.ts']);
      expect(items[1]!.files_overlap).toEqual(['src/a.ts']);

      // One GitHub lookup for this PR's changed paths.
      expect(github.pathPullsCalls).toHaveLength(1);
      expect([...github.pathPullsCalls[0]!.paths].sort()).toEqual(['src/a.ts', 'src/b.ts']);
      await app.close();
    });

    it('no GitHub token (ConfigError from container.github) → 200 degraded no_github_token with empty history (FR-026)', async () => {
      const app = await appWith();
      const pr = await setupPr(['src/a.ts'], 7);
      const spy = vi
        .spyOn(app.container, 'github')
        .mockRejectedValue(new ConfigError('GITHUB_TOKEN is not configured'));

      const { res, body } = await get(app, pr.id, 'prior-prs');
      expect(res.statusCode).toBe(200);
      expect(body).toEqual({ history: [], degraded: true, reason: 'no_github_token' });
      expect(spy).toHaveBeenCalled();
      await app.close();
    });

    it('a GitHub 429 → 200 degraded rate_limited; another failure → 200 degraded github_failed (FR-026)', async () => {
      const limited = await appWith({
        github: new MockGitHubClient({ pathPulls: Object.assign(new Error('x'), { status: 429 }) }),
      });
      const pr1 = await setupPr(['src/a.ts'], 7);
      const r1 = await get(limited, pr1.id, 'prior-prs');
      expect(r1.res.statusCode).toBe(200);
      expect(r1.body).toEqual({ history: [], degraded: true, reason: 'rate_limited' });
      await limited.close();

      const broken = await appWith({
        github: new MockGitHubClient({ pathPulls: Object.assign(new Error('boom'), { status: 500 }) }),
      });
      const pr2 = await setupPr(['src/a.ts'], 7);
      const r2 = await get(broken, pr2.id, 'prior-prs');
      expect(r2.res.statusCode).toBe(200);
      expect(r2.body).toEqual({ history: [], degraded: true, reason: 'github_failed' });
      await broken.close();
    });

    it('an unknown PR id → 404 not_found on /prior-prs too (FR-012)', async () => {
      const app = await appWith();
      const { res, body } = await get(app, '00000000-0000-4000-8000-000000000000', 'prior-prs');
      expect(res.statusCode).toBe(404);
      expect(body.error.code).toBe('not_found');
      await app.close();
    });
  });
});
