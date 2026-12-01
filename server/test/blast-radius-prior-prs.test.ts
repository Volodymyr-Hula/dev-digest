import { describe, it, expect, vi } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import type { PathPull, PathPulls } from '@devdigest/shared';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { classifyGitHubError, toPriorPrs } from '../src/modules/blast-radius/helpers.js';
import { BlastRadiusService } from '../src/modules/blast-radius/service.js';
import {
  PRIOR_PRS_CACHE_MAX_ENTRIES,
  PRIOR_PRS_CACHE_TTL_MS,
} from '../src/modules/blast-radius/constants.js';
import type { BlastLogger, BlastReads } from '../src/modules/blast-radius/types.js';
import type { BlastResult, RepoIntel } from '../src/modules/repo-intel/types.js';
import type { PullRow, RepoRow } from '../src/db/rows.js';
import { ConfigError, NotFoundError } from '../src/platform/errors.js';

/**
 * Prior-PR helper, GitHub error classification, and the BlastRadiusService
 * (prior-PR TTL cache + getBlast). No DB: `reads` and `repoIntel` are plain objects.
 * Spec: specs/blast-radius.md FR-020, FR-021, FR-023 .. FR-026, FR-046.
 */

const WS = 'ws-1';

const pr = (number: number, merged_at: string | null, extra: Partial<PathPull> = {}): PathPull => ({
  number,
  title: `PR ${number}`,
  author: 'dev',
  merged_at,
  ...extra,
});

// ---- toPriorPrs ------------------------------------------------------------

describe('toPriorPrs', () => {
  it('drops unmerged PRs and the PR under review, and maps to PrHistoryItem with empty notes', () => {
    const input: PathPulls[] = [
      {
        path: 'src/a.ts',
        pulls: [
          pr(1, '2026-05-01T00:00:00Z', { title: 'Merged one', author: 'ann' }),
          pr(2, null),
          pr(42, '2026-05-02T00:00:00Z'),
        ],
      },
    ];

    expect(toPriorPrs(input, 42, 10)).toEqual([
      {
        pr_number: 1,
        title: 'Merged one',
        merged_at: '2026-05-01T00:00:00Z',
        author: 'ann',
        files_overlap: ['src/a.ts'],
        notes: '',
      },
    ]);
  });

  it('merges a PR reached from two paths into one item with both paths in first-seen order', () => {
    const input: PathPulls[] = [
      { path: 'src/b.ts', pulls: [pr(7, '2026-05-01T00:00:00Z'), pr(8, '2026-04-01T00:00:00Z')] },
      { path: 'src/a.ts', pulls: [pr(7, '2026-05-01T00:00:00Z')] },
      // the same PR twice through one path must not repeat the path
      { path: 'src/a.ts', pulls: [pr(7, '2026-05-01T00:00:00Z')] },
    ];

    const out = toPriorPrs(input, 99, 10);

    expect(out.map((p) => p.pr_number)).toEqual([7, 8]);
    expect(out[0]!.files_overlap).toEqual(['src/b.ts', 'src/a.ts']);
    expect(out[1]!.files_overlap).toEqual(['src/b.ts']);
  });

  it('sorts by merged_at descending regardless of input order', () => {
    const input: PathPulls[] = [
      {
        path: 'src/a.ts',
        pulls: [pr(1, '2026-01-01T00:00:00Z'), pr(2, '2026-03-01T00:00:00Z'), pr(3, '2026-02-01T00:00:00Z')],
      },
    ];

    expect(toPriorPrs(input, 99, 10).map((p) => p.pr_number)).toEqual([2, 3, 1]);
  });

  it('caps the result at max, keeping the most recent', () => {
    const pulls = Array.from({ length: 5 }, (_, i) => pr(i + 1, `2026-01-0${i + 1}T00:00:00Z`));

    expect(toPriorPrs([{ path: 'src/a.ts', pulls }], 99, 3).map((p) => p.pr_number)).toEqual([5, 4, 3]);
  });

  it('returns an empty list for no paths or only unmerged PRs', () => {
    expect(toPriorPrs([], 1, 10)).toEqual([]);
    expect(toPriorPrs([{ path: 'a', pulls: [pr(1, null)] }], 9, 10)).toEqual([]);
  });
});

// ---- classifyGitHubError ---------------------------------------------------

describe('classifyGitHubError', () => {
  const http = (fields: Record<string, unknown>) => Object.assign(new Error('gh'), fields);

  it('maps a missing token (ConfigError) to no_github_token', () => {
    expect(classifyGitHubError(new ConfigError('GitHub token is not configured'))).toBe('no_github_token');
  });

  it('maps status 429, read from status, statusCode or response.status, to rate_limited', () => {
    expect(classifyGitHubError(http({ status: 429 }))).toBe('rate_limited');
    expect(classifyGitHubError(http({ statusCode: 429 }))).toBe('rate_limited');
    expect(classifyGitHubError(http({ response: { status: 429 } }))).toBe('rate_limited');
  });

  it('maps 403 to rate_limited only when x-ratelimit-remaining is 0', () => {
    expect(
      classifyGitHubError(http({ status: 403, response: { headers: { 'x-ratelimit-remaining': '0' } } })),
    ).toBe('rate_limited');
    expect(
      classifyGitHubError(http({ response: { status: 403, headers: { 'x-ratelimit-remaining': '0' } } })),
    ).toBe('rate_limited');
    expect(
      classifyGitHubError(http({ status: 403, response: { headers: { 'x-ratelimit-remaining': '12' } } })),
    ).toBe('github_failed');
    expect(classifyGitHubError(http({ status: 403 }))).toBe('github_failed');
  });

  it('maps 500, other statuses and unknown values to github_failed', () => {
    expect(classifyGitHubError(http({ status: 500 }))).toBe('github_failed');
    expect(classifyGitHubError(http({ status: 404 }))).toBe('github_failed');
    expect(classifyGitHubError(new Error('socket hang up'))).toBe('github_failed');
    expect(classifyGitHubError('boom')).toBe('github_failed');
    expect(classifyGitHubError(undefined)).toBe('github_failed');
    expect(classifyGitHubError(null)).toBe('github_failed');
  });
});

// ---- BlastRadiusService: shared fakes --------------------------------------

interface PullSpec {
  repoId: string;
  headSha: string;
  number: number;
}

function makeReads(opts: { pulls?: Record<string, PullSpec>; files?: string[] } = {}) {
  const pulls: Record<string, PullSpec> = opts.pulls ?? {
    pr1: { repoId: 'repo-1', headSha: 'sha-a', number: 42 },
  };
  const reads = {
    getPull: vi.fn(async (workspaceId: string, prId: string) =>
      workspaceId === WS && pulls[prId] ? ({ id: prId, ...pulls[prId] } as unknown as PullRow) : undefined,
    ),
    getRepo: vi.fn(async (repoId: string) => ({ id: repoId, owner: 'acme', name: 'shop' }) as unknown as RepoRow),
    getPrFiles: vi.fn(async () => (opts.files ?? ['src/a.ts', 'src/b.ts']).map((path) => ({ path }))),
  } satisfies BlastReads;
  return reads;
}

const noIntel = {
  getBlastRadius: vi.fn(async () => {
    throw new Error('repoIntel must not be used for prior PRs');
  }),
} as unknown as RepoIntel;

function makeClock(start = 1_000_000) {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v), advance: (ms: number) => (t += ms) };
}


// ---- BlastRadiusService.getPriorPrs ----------------------------------------

describe('BlastRadiusService.getPriorPrs', () => {
  it('builds history from the GitHub port: merged only, own PR excluded, newest first', async () => {
    const gh = new MockGitHubClient();
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: noIntel, github: async () => gh });

    const out = await svc.getPriorPrs(WS, 'pr1');

    // MockGitHubClient default pulls: #101 (newest), #102, and an unmerged #103.
    expect(out.degraded).toBeUndefined();
    expect(out.history.map((h) => h.pr_number)).toEqual([101, 102]);
    expect(out.history[0]!.files_overlap).toEqual(['src/a.ts', 'src/b.ts']);
    expect(out.history.every((h) => h.notes === '')).toBe(true);
  });

  it('excludes the PR under review by its number', async () => {
    const gh = new MockGitHubClient({
      pathPulls: [{ path: 'src/a.ts', pulls: [pr(42, '2026-05-01T00:00:00Z'), pr(5, '2026-04-01T00:00:00Z')] }],
    });
    const svc = new BlastRadiusService({ reads: makeReads({ files: ['src/a.ts'] }), repoIntel: noIntel, github: async () => gh });

    expect((await svc.getPriorPrs(WS, 'pr1')).history.map((h) => h.pr_number)).toEqual([5]);
  });

  it('caps the lookup at 10 paths and 10 commits per path, and the answer at 10 PRs (FR-025)', async () => {
    const files = Array.from({ length: 12 }, (_, i) => `src/f${i}.ts`);
    const gh = new MockGitHubClient({
      pathPulls: [
        {
          path: 'src/f0.ts',
          pulls: Array.from({ length: 15 }, (_, i) => pr(100 + i, `2026-02-${String(i + 1).padStart(2, '0')}T00:00:00Z`)),
        },
      ],
    });
    const svc = new BlastRadiusService({ reads: makeReads({ files }), repoIntel: noIntel, github: async () => gh });

    const out = await svc.getPriorPrs(WS, 'pr1');

    expect(gh.pathPullsCalls).toHaveLength(1);
    expect(gh.pathPullsCalls[0]!.paths).toEqual(files.slice(0, 10));
    expect(gh.pathPullsCalls[0]!.commitsPerPath).toBe(10);
    expect(out.history).toHaveLength(10);
    expect(out.history[0]!.pr_number).toBe(114);
  });

  it('answers a repeat call within the TTL from cache with zero port calls, and refetches after the TTL', async () => {
    const gh = new MockGitHubClient();
    const clock = makeClock();
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: noIntel, github: async () => gh, now: clock.now });

    const first = await svc.getPriorPrs(WS, 'pr1');
    expect(gh.pathPullsCalls).toHaveLength(1);

    clock.advance(PRIOR_PRS_CACHE_TTL_MS - 1);
    const second = await svc.getPriorPrs(WS, 'pr1');
    expect(gh.pathPullsCalls).toHaveLength(1);
    expect(second).toEqual(first);

    clock.advance(2); // now past the TTL
    await svc.getPriorPrs(WS, 'pr1');
    expect(gh.pathPullsCalls).toHaveLength(2);

    // the refetch started a fresh TTL window
    clock.advance(PRIOR_PRS_CACHE_TTL_MS - 1);
    await svc.getPriorPrs(WS, 'pr1');
    expect(gh.pathPullsCalls).toHaveLength(2);
  });

  it('keys the cache by (repoId, headSha): a new head sha or another repo is a miss', async () => {
    const gh = new MockGitHubClient();
    const reads = makeReads({
      pulls: {
        pr1: { repoId: 'repo-1', headSha: 'sha-a', number: 42 },
        pr1Pushed: { repoId: 'repo-1', headSha: 'sha-b', number: 42 },
        otherRepo: { repoId: 'repo-2', headSha: 'sha-a', number: 42 },
      },
    });
    const svc = new BlastRadiusService({ reads, repoIntel: noIntel, github: async () => gh, now: makeClock().now });

    await svc.getPriorPrs(WS, 'pr1');
    expect(gh.pathPullsCalls).toHaveLength(1);

    await svc.getPriorPrs(WS, 'pr1Pushed');
    expect(gh.pathPullsCalls).toHaveLength(2);

    await svc.getPriorPrs(WS, 'otherRepo');
    expect(gh.pathPullsCalls).toHaveLength(3);

    // every one of the three is now cached
    await svc.getPriorPrs(WS, 'pr1');
    await svc.getPriorPrs(WS, 'pr1Pushed');
    await svc.getPriorPrs(WS, 'otherRepo');
    expect(gh.pathPullsCalls).toHaveLength(3);
  });

  it('keys the cache by PR number too: two PRs in one repo with the same head sha never share an entry', async () => {
    const gh = new MockGitHubClient({
      pathPulls: [
        {
          path: 'src/a.ts',
          pulls: [pr(42, '2026-05-03T00:00:00Z'), pr(43, '2026-05-02T00:00:00Z'), pr(5, '2026-04-01T00:00:00Z')],
        },
      ],
    });
    const reads = makeReads({
      files: ['src/a.ts'],
      pulls: {
        prA: { repoId: 'repo-1', headSha: 'sha-same', number: 42 },
        prB: { repoId: 'repo-1', headSha: 'sha-same', number: 43 },
      },
    });
    const svc = new BlastRadiusService({ reads, repoIntel: noIntel, github: async () => gh, now: makeClock().now });

    const a = await svc.getPriorPrs(WS, 'prA');
    const b = await svc.getPriorPrs(WS, 'prB');

    // each PR is a miss of its own, and each result excludes only itself
    expect(gh.pathPullsCalls).toHaveLength(2);
    expect(a.history.map((h) => h.pr_number)).toEqual([43, 5]);
    expect(b.history.map((h) => h.pr_number)).toEqual([42, 5]);

    // both are now cached independently, and a cache hit still serves the right PR's answer
    expect((await svc.getPriorPrs(WS, 'prA')).history.map((h) => h.pr_number)).toEqual([43, 5]);
    expect((await svc.getPriorPrs(WS, 'prB')).history.map((h) => h.pr_number)).toEqual([42, 5]);
    expect(gh.pathPullsCalls).toHaveLength(2);
  });

  it('does not cache a degraded result: the next call retries GitHub and a success is then cached', async () => {
    const failing = new MockGitHubClient({ pathPulls: Object.assign(new Error('rate limit'), { status: 429 }) });
    const healthy = new MockGitHubClient();
    let current: MockGitHubClient = failing;
    const svc = new BlastRadiusService({
      reads: makeReads(),
      repoIntel: noIntel,
      github: async () => current,
      now: makeClock().now,
    });

    const degraded = await svc.getPriorPrs(WS, 'pr1');
    expect(degraded).toEqual({ history: [], degraded: true, reason: 'rate_limited' });

    current = healthy;
    const recovered = await svc.getPriorPrs(WS, 'pr1');
    expect(healthy.pathPullsCalls).toHaveLength(1);
    expect(recovered.degraded).toBeUndefined();
    expect(recovered.history.length).toBeGreaterThan(0);

    await svc.getPriorPrs(WS, 'pr1');
    expect(healthy.pathPullsCalls).toHaveLength(1);
  });

  it('logs one warn with ids, reason and the error message string when GitHub fails, and still answers degraded', async () => {
    const failure = Object.assign(new Error('API rate limit exceeded'), { status: 429 });
    const gh = new MockGitHubClient({ pathPulls: failure });
    const { logger, info, warn } = makeLogger();
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: noIntel, github: async () => gh });

    const out = await svc.getPriorPrs(WS, 'pr1', logger);

    expect(out).toEqual({ history: [], degraded: true, reason: 'rate_limited' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      { prId: 'pr1', repoId: 'repo-1', reason: 'rate_limited', err: 'API rate limit exceeded' },
      'prior-prs: degraded',
    );
    // message string only: no Error object and no stack leaks into the log line
    const [fields] = warn.mock.calls[0]!;
    const err = (fields as { err: unknown }).err;
    expect(typeof err).toBe('string');
    expect(err).not.toContain('\n    at ');
    expect(info).not.toHaveBeenCalled();
  });

  it('logs a non-Error rejection as a string and classifies a missing token as no_github_token', async () => {
    const { logger, warn } = makeLogger();
    const svc = new BlastRadiusService({
      reads: makeReads(),
      repoIntel: noIntel,
      github: async () => {
        throw new ConfigError('GitHub token is not configured');
      },
    });

    await svc.getPriorPrs(WS, 'pr1', logger);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      { prId: 'pr1', repoId: 'repo-1', reason: 'no_github_token', err: 'GitHub token is not configured' },
      'prior-prs: degraded',
    );

    const raw = new BlastRadiusService({
      reads: makeReads(),
      repoIntel: noIntel,
      github: async () => {
        throw 'plain failure'; // eslint-disable-line no-throw-literal
      },
    });
    await raw.getPriorPrs(WS, 'pr1', logger);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[1]![0]).toMatchObject({ reason: 'github_failed', err: 'plain failure' });
  });

  it('does not warn on success, on a cache hit, or when the PR has no changed files', async () => {
    const { logger, warn } = makeLogger();
    const svc = new BlastRadiusService({
      reads: makeReads(),
      repoIntel: noIntel,
      github: async () => new MockGitHubClient(),
      now: makeClock().now,
    });

    await svc.getPriorPrs(WS, 'pr1', logger);
    await svc.getPriorPrs(WS, 'pr1', logger);
    const empty = new BlastRadiusService({
      reads: makeReads({ files: [] }),
      repoIntel: noIntel,
      github: async () => new MockGitHubClient(),
    });
    await empty.getPriorPrs(WS, 'pr1', logger);

    expect(warn).not.toHaveBeenCalled();
  });

  it('returns a degraded 200 body per failure kind instead of throwing', async () => {
    const reasonFor = async (github: () => Promise<MockGitHubClient>) =>
      new BlastRadiusService({ reads: makeReads(), repoIntel: noIntel, github }).getPriorPrs(WS, 'pr1');

    expect(
      await reasonFor(async () => {
        throw new ConfigError('GitHub token is not configured');
      }),
    ).toEqual({ history: [], degraded: true, reason: 'no_github_token' });

    expect(
      await reasonFor(
        async () => new MockGitHubClient({ pathPulls: Object.assign(new Error('rl'), { status: 429 }) }),
      ),
    ).toEqual({ history: [], degraded: true, reason: 'rate_limited' });

    expect(
      await reasonFor(
        async () => new MockGitHubClient({ pathPulls: Object.assign(new Error('boom'), { status: 500 }) }),
      ),
    ).toEqual({ history: [], degraded: true, reason: 'github_failed' });

    expect(
      await reasonFor(async () => new MockGitHubClient({ pathPulls: new Error('socket hang up') })),
    ).toEqual({ history: [], degraded: true, reason: 'github_failed' });
  });

  it('evicts the oldest entry first (FIFO) once the cache holds CACHE_MAX_ENTRIES', async () => {
    const total = PRIOR_PRS_CACHE_MAX_ENTRIES + 1;
    const pulls: Record<string, PullSpec> = {};
    for (let i = 0; i < total; i++) pulls[`pr${i}`] = { repoId: 'repo-1', headSha: `sha-${i}`, number: 42 };
    const gh = new MockGitHubClient();
    const svc = new BlastRadiusService({
      reads: makeReads({ pulls }),
      repoIntel: noIntel,
      github: async () => gh,
      now: makeClock().now,
    });

    for (let i = 0; i < total; i++) await svc.getPriorPrs(WS, `pr${i}`);
    expect(gh.pathPullsCalls).toHaveLength(total);

    // newest and second-oldest are still cached
    await svc.getPriorPrs(WS, `pr${total - 1}`);
    await svc.getPriorPrs(WS, 'pr1');
    expect(gh.pathPullsCalls).toHaveLength(total);

    // the oldest was evicted
    await svc.getPriorPrs(WS, 'pr0');
    expect(gh.pathPullsCalls).toHaveLength(total + 1);
  });

  it('throws NotFoundError for an unknown PR without touching GitHub', async () => {
    const gh = new MockGitHubClient();
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: noIntel, github: async () => gh });

    await expect(svc.getPriorPrs(WS, 'missing')).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getPriorPrs('other-ws', 'pr1')).rejects.toBeInstanceOf(NotFoundError);
    expect(gh.pathPullsCalls).toHaveLength(0);
  });

  it('answers an empty history without a GitHub call when the PR has no changed files', async () => {
    const gh = new MockGitHubClient();
    const svc = new BlastRadiusService({ reads: makeReads({ files: [] }), repoIntel: noIntel, github: async () => gh });

    expect(await svc.getPriorPrs(WS, 'pr1')).toEqual({ history: [] });
    expect(gh.pathPullsCalls).toHaveLength(0);
  });
});

// ---- BlastRadiusService.getBlast -------------------------------------------

function facadeResult(over: Partial<BlastResult> = {}): BlastResult {
  return {
    changedSymbols: [{ file: 'src/svc.ts', name: 'createOrder', kind: 'function' }],
    callers: [
      { file: 'src/a.ts', symbol: 'a', viaSymbol: 'createOrder', viaFile: 'src/svc.ts', line: 3, rank: 0.5 },
      { file: 'src/b.ts', symbol: 'b', viaSymbol: 'createOrder', viaFile: 'src/svc.ts', line: 4, rank: 0.4 },
    ],
    impactedEndpoints: [],
    factsByFile: { 'src/a.ts': { endpoints: ['GET /orders'], crons: [] } },
    source: 'persistent',
    indexStatus: 'full',
    ...over,
  };
}

function makeIntel(result: BlastResult) {
  const getBlastRadius = vi.fn(async (_repoId: string, _files: string[]) => result);
  return { intel: { getBlastRadius } as unknown as RepoIntel, getBlastRadius };
}

function makeLogger() {
  const info = vi.fn<(obj: unknown, msg?: string) => void>();
  const warn = vi.fn<(obj: unknown, msg?: string) => void>();
  return { logger: { info, warn } satisfies BlastLogger, info, warn };
}

describe('BlastRadiusService.getBlast', () => {
  it('calls the facade exactly once with the repo and the PR file paths, and returns a valid BlastRadius', async () => {
    const { intel, getBlastRadius } = makeIntel(facadeResult());
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: intel, github: async () => new MockGitHubClient() });

    const out = await svc.getBlast(WS, 'pr1');

    expect(getBlastRadius).toHaveBeenCalledTimes(1);
    expect(getBlastRadius).toHaveBeenCalledWith('repo-1', ['src/a.ts', 'src/b.ts']);
    expect(BlastRadius.safeParse(out).success).toBe(true);
    expect(out.downstream[0]!.callers.map((c) => c.name)).toEqual(['a', 'b']);
    expect(out.downstream[0]!.endpoints_affected).toEqual(['GET /orders']);
  });

  it('throws NotFoundError for an unknown or foreign-workspace PR and never asks the facade', async () => {
    const { intel, getBlastRadius } = makeIntel(facadeResult());
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: intel, github: async () => new MockGitHubClient() });

    await expect(svc.getBlast(WS, 'missing')).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getBlast('other-ws', 'pr1')).rejects.toBeInstanceOf(NotFoundError);
    expect(getBlastRadius).not.toHaveBeenCalled();
  });

  it('throws a plain Error, not a ZodError, when the facade result breaks the contract', async () => {
    const broken = facadeResult({
      callers: [
        // a non-integer line violates BlastCaller.line (z.number().int())
        { file: 'src/a.ts', symbol: 'a', viaSymbol: 'createOrder', viaFile: 'src/svc.ts', line: 1.5, rank: 0.5 },
      ],
    });
    const { intel } = makeIntel(broken);
    const { logger, info } = makeLogger();
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: intel, github: async () => new MockGitHubClient() });

    const err = await svc.getBlast(WS, 'pr1', logger).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(Error);
    expect((err as Error).name).not.toBe('ZodError');
    expect(err).not.toBeInstanceOf(NotFoundError);
    expect((err as Error).message).toMatch(/BlastRadius contract/);
    expect(info).not.toHaveBeenCalled();
  });

  it('logs one info line with ids, source, index status and counts when served from the persistent index', async () => {
    const { intel } = makeIntel(facadeResult({ source: 'persistent', indexStatus: 'partial', degraded: true, reason: 'index_partial' }));
    const { logger, info } = makeLogger();
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: intel, github: async () => new MockGitHubClient() });

    await svc.getBlast(WS, 'pr1', logger);

    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      {
        prId: 'pr1',
        repoId: 'repo-1',
        source: 'persistent',
        indexStatus: 'partial',
        reason: 'index_partial',
        symbols: 1,
        callers: 2,
      },
      'blast: served from persistent index',
    );
  });

  it('logs the fallback message and reason when the persistent index was not used', async () => {
    const { intel } = makeIntel(
      facadeResult({ source: 'fallback', indexStatus: 'none', degraded: true, reason: 'no_data', callers: [], factsByFile: undefined }),
    );
    const { logger, info } = makeLogger();
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: intel, github: async () => new MockGitHubClient() });

    await svc.getBlast(WS, 'pr1', logger);

    expect(info).toHaveBeenCalledTimes(1);
    const [obj, msg] = info.mock.calls[0]!;
    expect(msg).toBe('blast: served from fallback');
    expect(obj).toMatchObject({
      prId: 'pr1',
      repoId: 'repo-1',
      source: 'fallback',
      indexStatus: 'none',
      reason: 'no_data',
      symbols: 1,
      callers: 0,
    });
  });

  it('does not use the GitHub port', async () => {
    const { intel } = makeIntel(facadeResult());
    const github = vi.fn(async () => new MockGitHubClient());
    const svc = new BlastRadiusService({ reads: makeReads(), repoIntel: intel, github });

    await svc.getBlast(WS, 'pr1');

    expect(github).not.toHaveBeenCalled();
  });
});
