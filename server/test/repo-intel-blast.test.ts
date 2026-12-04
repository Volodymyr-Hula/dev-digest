import { describe, it, expect, vi } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { FullSymbolRow, ResolvedCallerRow } from '../src/modules/repo-intel/repository.js';
import type { BlastCallerRow, IndexState } from '../src/modules/repo-intel/types.js';
import { BFS_DEPTH, MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';
import {
  advanceImporterHop,
  capCallersPerSymbol,
  excludeDeclaringFile,
  isTestFile,
  unionFactsByOrigin,
} from '../src/modules/repo-intel/helpers.js';

/**
 * Blast-radius facade (FR-006..FR-011): per-(viaFile, viaSymbol) caller cap,
 * declaring-file exclusion on both paths, importer-hop facts bounded by
 * BFS_DEPTH, a persistent path that never touches the clone, and the test-file
 * filter (`isTestFile`) applied to changed symbols, callers (before the cap) and
 * importer-hop edges.
 *
 * No Postgres, no clone. The service's `repo` is replaced with in-memory reads;
 * the container is a strict proxy that throws on any property the blast path
 * has no business reading (git, github, llm, ...).
 */

const A_FILE = 'src/a.ts';
const B_FILE = 'src/b.ts';

interface World {
  /** symbols per declaring file */
  symbols?: FullSymbolRow[];
  callers?: ResolvedCallerRow[];
  /** importer edges: `fromFile` imports `toFile` */
  edges?: Array<{ fromFile: string; toFile: string }>;
  facts?: Array<{ filePath: string; endpoints: string[]; crons: string[] }>;
}

function sym(path: string, name: string): FullSymbolRow {
  return { path, name, kind: 'function', line: 1, endLine: 9, exported: true, signature: null };
}

function fullState(): IndexState {
  return {
    repoId: 'r1',
    status: 'full',
    filesIndexed: 10,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: 'abc',
    indexerVersion: 2,
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
}

function build(world: World, opts: { clonePath?: string | null; state?: IndexState | null } = {}) {
  const codeIndex = {
    symbols: vi.fn(async () => []),
    references: vi.fn(async () => []),
  };
  const allowed: Record<string, unknown> = {
    config: { repoIntelEnabled: true },
    db: {},
    codeIndex,
  };
  const container = new Proxy(allowed, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      throw new Error(`blast path touched container.${String(prop)}`);
    },
  }) as never;

  const svc = new RepoIntelService(container);
  const repo = {
    tryGetIndexState: vi.fn(async () => (opts.state === undefined ? fullState() : opts.state)),
    getRepoBasics: vi.fn(async () => ({
      id: 'r1',
      owner: 'o',
      name: 'n',
      defaultBranch: 'main',
      clonePath: opts.clonePath === undefined ? '/nonexistent-clone' : opts.clonePath,
    })),
    getSymbolRows: vi.fn(async (_id: string, paths: string[]) =>
      (world.symbols ?? []).filter((s) => paths.includes(s.path)),
    ),
    getResolvedCallers: vi.fn(async () => world.callers ?? []),
    getImporters: vi.fn(async (_id: string, files: string[]) =>
      (world.edges ?? []).filter((e) => files.includes(e.toFile)),
    ),
    getFileFacts: vi.fn(async (_id: string, files: string[]) =>
      (world.facts ?? []).filter((f) => files.includes(f.filePath)),
    ),
  };
  (svc as unknown as { repo: unknown }).repo = repo;
  return { svc, repo, codeIndex };
}

function callersOf(name: string, declFile: string, n: number, rankOf: (i: number) => number, dir = 'src/c'): ResolvedCallerRow[] {
  return Array.from({ length: n }, (_, i) => ({
    fromPath: `${dir}/${name.toLowerCase()}${i + 1}.ts`,
    toSymbol: name,
    declFile,
    line: 5,
    rank: rankOf(i),
  }));
}

const by = (rows: BlastCallerRow[], viaSymbol: string, viaFile: string) =>
  rows.filter((c) => c.viaSymbol === viaSymbol && c.viaFile === viaFile);

describe('getBlastRadius — persistent path', () => {
  it('caps callers PER symbol: 25 callers of A -> MAX_CALLERS_PER_SYMBOL (highest rank), 3 of B all kept', async () => {
    // B's callers rank BELOW every A caller: a global cap would starve B.
    const callers = [
      ...callersOf('A', A_FILE, 25, (i) => 10 + i), // ranks 10..34
      ...callersOf('B', B_FILE, 3, (i) => 0.1 + i / 100),
    ];
    const { svc } = build({ symbols: [sym(A_FILE, 'A'), sym(B_FILE, 'B')], callers });

    const blast = await svc.getBlastRadius('r1', [A_FILE, B_FILE]);

    const a = by(blast.callers, 'A', A_FILE);
    const b = by(blast.callers, 'B', B_FILE);
    expect(a).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(b).toHaveLength(3);
    // The kept A callers are the top-ranked ones: the 5 lowest (ranks 10..14) are dropped.
    const dropped = 25 - MAX_CALLERS_PER_SYMBOL;
    expect(Math.min(...a.map((c) => c.rank))).toBe(10 + dropped);
    expect(blast.callers).toHaveLength(MAX_CALLERS_PER_SYMBOL + 3);
  });

  it('groups by (viaFile, viaSymbol): the same symbol name declared in two changed files is capped separately', async () => {
    const callers = [
      ...callersOf('helper', A_FILE, MAX_CALLERS_PER_SYMBOL + 2, (i) => i + 1, 'src/ca'),
      ...callersOf('helper', B_FILE, MAX_CALLERS_PER_SYMBOL + 2, (i) => i + 1, 'src/cb'),
    ];
    const { svc } = build({ symbols: [sym(A_FILE, 'helper'), sym(B_FILE, 'helper')], callers });

    const blast = await svc.getBlastRadius('r1', [A_FILE, B_FILE]);

    expect(by(blast.callers, 'helper', A_FILE)).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(by(blast.callers, 'helper', B_FILE)).toHaveLength(MAX_CALLERS_PER_SYMBOL);
  });

  it('every caller carries viaFile = the declaring file; none has file === viaFile, a changed-file caller of another changed file stays', async () => {
    const callers: ResolvedCallerRow[] = [
      { fromPath: A_FILE, toSymbol: 'A', declFile: A_FILE, line: 3, rank: 9 }, // A calls itself: dropped
      { fromPath: 'src/x.ts', toSymbol: 'A', declFile: A_FILE, line: 3, rank: 1 },
      { fromPath: B_FILE, toSymbol: 'A', declFile: A_FILE, line: 7, rank: 2 }, // changed file calling another changed file: kept
      { fromPath: A_FILE, toSymbol: 'B', declFile: B_FILE, line: 8, rank: 2 }, // kept
      { fromPath: B_FILE, toSymbol: 'B', declFile: B_FILE, line: 2, rank: 5 }, // dropped
    ];
    const { svc } = build({ symbols: [sym(A_FILE, 'A'), sym(B_FILE, 'B')], callers });

    const blast = await svc.getBlastRadius('r1', [A_FILE, B_FILE]);

    expect(blast.callers.some((c) => c.file === c.viaFile)).toBe(false);
    expect(blast.callers.map((c) => `${c.file}>${c.viaFile}:${c.viaSymbol}`).sort()).toEqual([
      `${A_FILE}>${B_FILE}:B`,
      `${B_FILE}>${A_FILE}:A`,
      `src/x.ts>${A_FILE}:A`,
    ]);
  });

  it('never reads the clone: no codeIndex.symbols/references, no getRepoBasics, even with a clonePath set', async () => {
    const { svc, repo, codeIndex } = build(
      {
        symbols: [sym(A_FILE, 'A')],
        callers: callersOf('A', A_FILE, 2, () => 1),
        edges: [{ fromFile: 'src/routes.ts', toFile: 'src/c/a1.ts' }],
        facts: [{ filePath: 'src/routes.ts', endpoints: ['GET /a'], crons: [] }],
      },
      { clonePath: '/some/real/looking/clone' },
    );

    const blast = await svc.getBlastRadius('r1', [A_FILE]);

    expect(blast.source).toBe('persistent');
    expect(blast.callers).toHaveLength(2);
    expect(codeIndex.symbols).not.toHaveBeenCalled();
    expect(codeIndex.references).not.toHaveBeenCalled();
    expect(repo.getRepoBasics).not.toHaveBeenCalled();
    // The strict container proxy would have thrown on git/github/llm access too.
  });

  describe('importer-hop facts (BFS_DEPTH)', () => {
    const CALLER = 'src/services/pay.ts';
    const ROUTES = 'src/routes/pay.routes.ts';
    const APP = 'src/app.ts';
    const world = (extra: Partial<World> = {}): World => ({
      symbols: [sym(A_FILE, 'A')],
      callers: [{ fromPath: CALLER, toSymbol: 'A', declFile: A_FILE, line: 4, rank: 1 }],
      ...extra,
    });

    it('a caller file imported by a routes file contributes that file endpoints and crons', async () => {
      const { svc } = build(
        world({
          edges: [{ fromFile: ROUTES, toFile: CALLER }],
          facts: [
            { filePath: CALLER, endpoints: [], crons: ['job:own'] },
            { filePath: ROUTES, endpoints: ['POST /pay'], crons: ['0 * * * *'] },
          ],
        }),
      );

      const blast = await svc.getBlastRadius('r1', [A_FILE]);

      expect(BFS_DEPTH).toBeGreaterThanOrEqual(2);
      const f = blast.factsByFile?.[CALLER];
      expect(f?.endpoints).toEqual(['POST /pay']);
      expect([...(f?.crons ?? [])].sort()).toEqual(['0 * * * *', 'job:own']);
      expect(blast.impactedEndpoints).toContain('POST /pay');
      // The importer is NOT a caller: callers stay the direct references.
      expect(blast.callers.map((c) => c.file)).toEqual([CALLER]);
    });

    it('stops at BFS_DEPTH - 1 importer hops: a file two hops away only counts when BFS_DEPTH allows it', async () => {
      const { svc, repo } = build(
        world({
          edges: [
            { fromFile: ROUTES, toFile: CALLER },
            { fromFile: APP, toFile: ROUTES },
          ],
          facts: [
            { filePath: ROUTES, endpoints: ['POST /pay'], crons: [] },
            { filePath: APP, endpoints: ['GET /deep'], crons: [] },
          ],
        }),
      );

      const blast = await svc.getBlastRadius('r1', [A_FILE]);

      const endpoints = blast.factsByFile?.[CALLER]?.endpoints ?? [];
      expect(endpoints).toContain('POST /pay');
      expect(endpoints.includes('GET /deep')).toBe(BFS_DEPTH >= 3);
      expect(repo.getImporters.mock.calls.length).toBeLessThanOrEqual(BFS_DEPTH - 1);
    });

    it('an import cycle terminates and still attributes the cycle member endpoints', async () => {
      // CALLER <-> ROUTES import each other.
      const { svc, repo } = build(
        world({
          edges: [
            { fromFile: ROUTES, toFile: CALLER },
            { fromFile: CALLER, toFile: ROUTES },
          ],
          facts: [{ filePath: ROUTES, endpoints: ['POST /pay'], crons: [] }],
        }),
      );

      const blast = await svc.getBlastRadius('r1', [A_FILE]);

      expect(blast.factsByFile?.[CALLER]?.endpoints).toEqual(['POST /pay']);
      expect(repo.getImporters.mock.calls.length).toBeLessThanOrEqual(BFS_DEPTH - 1);
    });

    it('a caller with no file_facts row (and no importer facts) has empty facts and no endpoints', async () => {
      const OTHER = 'src/services/other.ts';
      const { svc } = build({
        symbols: [sym(A_FILE, 'A')],
        callers: [
          { fromPath: CALLER, toSymbol: 'A', declFile: A_FILE, line: 4, rank: 2 },
          { fromPath: OTHER, toSymbol: 'A', declFile: A_FILE, line: 4, rank: 1 },
        ],
        edges: [{ fromFile: ROUTES, toFile: CALLER }],
        facts: [{ filePath: ROUTES, endpoints: ['POST /pay'], crons: [] }],
      });

      const blast = await svc.getBlastRadius('r1', [A_FILE]);

      expect(blast.factsByFile?.[CALLER]?.endpoints).toEqual(['POST /pay']);
      // OTHER has no facts row and no importer with facts: empty, never an error.
      expect(blast.factsByFile?.[OTHER]?.endpoints ?? []).toEqual([]);
      expect(blast.factsByFile?.[OTHER]?.crons ?? []).toEqual([]);
      expect(blast.impactedEndpoints).toEqual(['POST /pay']);
    });
  });
});

describe('getBlastRadius — test-file filter (persistent path)', () => {
  const TEST_SPEC = 'src/a.test.ts';

  it('drops test-file callers BEFORE the per-symbol cap: 25 production + 5 higher-ranked test callers -> 20 production callers', async () => {
    const testCallers: ResolvedCallerRow[] = [
      'src/c/a.test.ts',
      'src/c/b.spec.tsx',
      'src/c/c.it.test.ts',
      'test/helpers/d.ts',
      'src/__tests__/e.ts',
    ].map((fromPath, i) => ({ fromPath, toSymbol: 'A', declFile: A_FILE, line: 5, rank: 100 + i }));
    // Production ranks 1..25, all BELOW every test caller: a cap applied first would keep 5 test callers.
    const prod = callersOf('A', A_FILE, 25, (i) => i + 1);
    const { svc } = build({ symbols: [sym(A_FILE, 'A')], callers: [...testCallers, ...prod] });

    const blast = await svc.getBlastRadius('r1', [A_FILE]);

    const a = by(blast.callers, 'A', A_FILE);
    expect(a).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(a.some((c) => isTestFile(c.file))).toBe(false);
    expect(a.every((c) => /^src\/c\/a\d+\.ts$/.test(c.file))).toBe(true);
    // the kept ones are the top-ranked production callers
    expect(Math.min(...a.map((c) => c.rank))).toBe(25 - MAX_CALLERS_PER_SYMBOL + 1);
    expect(blast.callers).toHaveLength(MAX_CALLERS_PER_SYMBOL);
  });

  it('a test caller of a symbol does not leave facts behind: its file has no factsByFile key and adds no endpoint', async () => {
    const { svc } = build({
      symbols: [sym(A_FILE, 'A')],
      callers: [
        { fromPath: 'src/prod.ts', toSymbol: 'A', declFile: A_FILE, line: 2, rank: 1 },
        { fromPath: 'e2e/flow.ts', toSymbol: 'A', declFile: A_FILE, line: 2, rank: 9 },
      ],
      facts: [
        { filePath: 'src/prod.ts', endpoints: ['GET /prod'], crons: [] },
        { filePath: 'e2e/flow.ts', endpoints: ['GET /e2e-only'], crons: ['job:e2e'] },
      ],
    });

    const blast = await svc.getBlastRadius('r1', [A_FILE]);

    expect(blast.callers.map((c) => c.file)).toEqual(['src/prod.ts']);
    expect(Object.keys(blast.factsByFile ?? {})).toEqual(['src/prod.ts']);
    expect(blast.impactedEndpoints).toEqual(['GET /prod']);
  });

  it('a changed symbol declared in a test file is dropped and never sent to the caller lookup', async () => {
    const { svc, repo } = build({
      symbols: [sym(A_FILE, 'A'), sym(TEST_SPEC, 'makeFixture'), sym('server/test/helpers/pg.ts', 'startPg')],
      callers: callersOf('A', A_FILE, 2, () => 1),
    });

    const blast = await svc.getBlastRadius('r1', [A_FILE, TEST_SPEC, 'server/test/helpers/pg.ts']);

    expect(blast.changedSymbols.map((s) => `${s.file}:${s.name}`)).toEqual([`${A_FILE}:A`]);
    const lookedUp = repo.getResolvedCallers.mock.calls[0]![2] as string[];
    expect(lookedUp).toEqual(['A']);
    expect(blast.callers).toHaveLength(2);
  });

  it('a change that only touches test files yields an empty, non-degraded persistent result', async () => {
    const { svc, repo } = build({
      symbols: [sym(TEST_SPEC, 'makeFixture')],
      callers: [{ fromPath: 'src/prod.ts', toSymbol: 'makeFixture', declFile: TEST_SPEC, line: 1, rank: 1 }],
    });

    const blast = await svc.getBlastRadius('r1', [TEST_SPEC]);

    expect(blast.source).toBe('persistent');
    expect(blast.changedSymbols).toEqual([]);
    expect(blast.callers).toEqual([]);
    expect(blast.impactedEndpoints).toEqual([]);
    expect(repo.getResolvedCallers).not.toHaveBeenCalled();
  });

  it('a test file importing a caller does not lend its endpoints/crons; a production importer still does', async () => {
    const CALLER = 'src/services/pay.ts';
    const ROUTES = 'src/routes/pay.routes.ts';
    const { svc } = build({
      symbols: [sym(A_FILE, 'A')],
      callers: [{ fromPath: CALLER, toSymbol: 'A', declFile: A_FILE, line: 4, rank: 1 }],
      edges: [
        { fromFile: 'src/services/pay.test.ts', toFile: CALLER },
        { fromFile: 'test/pay-routes.ts', toFile: CALLER },
        { fromFile: ROUTES, toFile: CALLER },
      ],
      facts: [
        { filePath: 'src/services/pay.test.ts', endpoints: ['GET /from-spec'], crons: ['job:spec'] },
        { filePath: 'test/pay-routes.ts', endpoints: ['GET /from-test-dir'], crons: [] },
        { filePath: ROUTES, endpoints: ['POST /pay'], crons: [] },
      ],
    });

    const blast = await svc.getBlastRadius('r1', [A_FILE]);

    expect(blast.factsByFile?.[CALLER]).toEqual({ endpoints: ['POST /pay'], crons: [] });
    expect(blast.impactedEndpoints).toEqual(['POST /pay']);
  });

  it('a caller whose only importer is a test file gets no facts key at all', async () => {
    const CALLER = 'src/services/pay.ts';
    const { svc } = build({
      symbols: [sym(A_FILE, 'A')],
      callers: [{ fromPath: CALLER, toSymbol: 'A', declFile: A_FILE, line: 4, rank: 1 }],
      edges: [{ fromFile: 'src/services/pay.spec.ts', toFile: CALLER }],
      facts: [{ filePath: 'src/services/pay.spec.ts', endpoints: ['GET /x'], crons: [] }],
    });

    const blast = await svc.getBlastRadius('r1', [A_FILE]);

    expect(blast.factsByFile?.[CALLER]).toBeUndefined();
    expect(blast.impactedEndpoints).toEqual([]);
  });
});

describe('getBlastRadius — fallback path (ripgrep over the clone)', () => {
  function fallbackIndex(codeIndex: { symbols: unknown; references: unknown }) {
    const aRefs = [
      { fromPath: A_FILE, toSymbol: 'A', line: 20 }, // the declaring file itself
      ...Array.from({ length: 25 }, (_, i) => ({ fromPath: `src/c/a${i + 1}.ts`, toSymbol: 'A', line: 5 })),
    ];
    const bRefs = [
      { fromPath: B_FILE, toSymbol: 'B', line: 4 }, // the declaring file itself
      ...Array.from({ length: 3 }, (_, i) => ({ fromPath: `src/c/b${i + 1}.ts`, toSymbol: 'B', line: 5 })),
    ];
    (codeIndex as { symbols: ReturnType<typeof vi.fn> }).symbols = vi.fn(async () => [
      { path: A_FILE, name: 'A', kind: 'function', line: 1 },
      { path: B_FILE, name: 'B', kind: 'function', line: 1 },
    ]);
    (codeIndex as { references: ReturnType<typeof vi.fn> }).references = vi.fn(async (_ref: unknown, name: string) =>
      name === 'A' ? aRefs : name === 'B' ? bRefs : [],
    );
  }

  it('drops callers in the declaring file, tags viaFile = declaring file, caps A at MAX_CALLERS_PER_SYMBOL and keeps all 3 of B', async () => {
    const { svc, codeIndex } = build({}, { state: null });
    fallbackIndex(codeIndex);

    const blast = await svc.getBlastRadius('r1', [A_FILE, B_FILE]);

    expect(blast.source).toBe('fallback');
    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe('no_data');
    expect(blast.indexStatus).toBe('none');
    expect(blast.callers.some((c) => c.file === c.viaFile)).toBe(false);
    expect(blast.callers.some((c) => c.file === A_FILE || c.file === B_FILE)).toBe(false);
    expect(by(blast.callers, 'A', A_FILE)).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(by(blast.callers, 'B', B_FILE)).toHaveLength(3);
    expect(blast.callers.every((c) => c.viaFile === (c.viaSymbol === 'A' ? A_FILE : B_FILE))).toBe(true);
  });
});

describe('getBlastRadius — test-file filter (fallback path)', () => {
  it('drops test-file callers before the cap (test refs listed first, ranks all 0) and keeps 20 production callers', async () => {
    const { svc, codeIndex } = build({}, { state: null });
    const testRefs = ['src/c/a.test.ts', 'src/c/b.spec.ts', 'test/helpers/x.ts', 'src/__tests__/y.ts', 'e2e/z.ts'].map(
      (fromPath) => ({ fromPath, toSymbol: 'A', line: 5 }),
    );
    const prodRefs = Array.from({ length: 25 }, (_, i) => ({ fromPath: `src/c/a${i + 1}.ts`, toSymbol: 'A', line: 5 }));
    codeIndex.symbols = vi.fn(async () => [{ path: A_FILE, name: 'A', kind: 'function', line: 1 }]);
    codeIndex.references = vi.fn(async () => [...testRefs, ...prodRefs]);

    const blast = await svc.getBlastRadius('r1', [A_FILE]);

    expect(blast.source).toBe('fallback');
    const a = by(blast.callers, 'A', A_FILE);
    expect(a).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(a.some((c) => isTestFile(c.file))).toBe(false);
    expect(a.every((c) => /^src\/c\/a\d+\.ts$/.test(c.file))).toBe(true);
  });

  it('drops changed symbols declared in test files and never looks up their references', async () => {
    const { svc, codeIndex } = build({}, { state: null });
    const lookups: string[] = [];
    codeIndex.symbols = vi.fn(async () => [
      { path: A_FILE, name: 'A', kind: 'function', line: 1 },
      { path: 'src/a.test.ts', name: 'makeFixture', kind: 'function', line: 1 },
      { path: 'test/helpers/pg.ts', name: 'startPg', kind: 'function', line: 1 },
    ]);
    codeIndex.references = vi.fn(async (_ref: unknown, name: string) => {
      lookups.push(name);
      return [{ fromPath: 'src/prod.ts', toSymbol: name, line: 3 }];
    });

    const blast = await svc.getBlastRadius('r1', [A_FILE, 'src/a.test.ts', 'test/helpers/pg.ts']);

    expect(blast.changedSymbols.map((s) => `${s.file}:${s.name}`)).toEqual([`${A_FILE}:A`]);
    expect(lookups).toEqual(['A']);
    expect(blast.callers.map((c) => `${c.file}>${c.viaSymbol}`)).toEqual([`src/prod.ts>A`]);
  });
});

describe('isTestFile', () => {
  it.each([
    ['src/a.test.ts', 'colocated .test.'],
    ['src/a.spec.tsx', 'colocated .spec.'],
    ['server/test/x.it.test.ts', 'integration .it.test.'],
    ['src/a.test.mjs', '.test. with mjs'],
    ['src/a.spec.cjs', '.spec. with cjs'],
    ['a.test.js', 'root-level .test.js'],
    ['server/test/helpers/pg.ts', 'file under a test/ segment'],
    ['test/a.ts', 'root test/ segment'],
    ['tests/a.ts', 'tests/ segment'],
    ['src/__tests__/a.ts', '__tests__ segment'],
    ['e2e/run.ts', 'root e2e/ segment'],
    ['client/e2e/flows/a.ts', 'nested e2e/ segment'],
    ['server\\test\\helpers\\pg.ts', 'Windows backslash path'],
    ['src\\a.test.ts', 'Windows backslash .test. file'],
  ])('is a test file: %s (%s)', (path) => {
    expect(isTestFile(path)).toBe(true);
  });

  it.each([
    ['src/testing-utils.ts', 'a name merely containing "test"'],
    ['src/contest.ts', '"test" is a suffix of the name'],
    ['src/latest/x.ts', '"test" is a suffix of a directory name'],
    ['src/test.ts', 'a file called test.ts is not a test directory'],
    ['src/tests.ts', 'a file called tests.ts'],
    ['src/e2e.ts', 'a file called e2e.ts'],
    ['src/test-utils/x.ts', 'a directory that only starts with "test"'],
    ['src/a.test.json', '.test. with a non-code extension'],
    ['src/a.test.ts.snap', 'a snapshot beside a test'],
    ['src/protest/a.ts', '"protest" directory'],
    ['src/attest.ts', 'ends in "test" without a dot'],
    ['src/spec.ts', 'a file called spec.ts'],
    ['server/src/modules/blast-radius/helpers.ts', 'plain production path'],
  ])('is production code: %s (%s)', (path) => {
    expect(isTestFile(path)).toBe(false);
  });
});

describe('repo-intel blast helpers (pure)', () => {
  const row = (over: Partial<BlastCallerRow>): BlastCallerRow => ({
    file: 'f.ts',
    symbol: 's',
    viaSymbol: 'A',
    viaFile: 'a.ts',
    line: 1,
    rank: 1,
    ...over,
  });

  it('capCallersPerSymbol keeps the highest rank per group and returns rank-desc order', () => {
    const rows = [
      row({ file: 'lo.ts', rank: 1 }),
      row({ file: 'hi.ts', rank: 9 }),
      row({ file: 'mid.ts', rank: 5 }),
      row({ file: 'other.ts', viaSymbol: 'B', viaFile: 'b.ts', rank: 0 }),
    ];
    const out = capCallersPerSymbol(rows, 2);
    expect(out.map((c) => c.file)).toEqual(['hi.ts', 'mid.ts', 'other.ts']);
    expect(capCallersPerSymbol([], 2)).toEqual([]);
  });

  it('excludeDeclaringFile drops only rows whose file equals viaFile', () => {
    const out = excludeDeclaringFile([
      row({ file: 'a.ts', viaFile: 'a.ts' }),
      row({ file: 'b.ts', viaFile: 'a.ts' }),
    ]);
    expect(out.map((c) => c.file)).toEqual(['b.ts']);
  });

  it('advanceImporterHop terminates on a cycle: the frontier empties within #files hops', () => {
    // a imports b, b imports c, c imports a (3-cycle). Start from caller file a.
    const edges = [
      { fromFile: 'c', toFile: 'b' },
      { fromFile: 'b', toFile: 'a' },
      { fromFile: 'a', toFile: 'c' },
    ];
    const origins = new Map<string, Set<string>>([['a', new Set(['a'])]]);
    let hops = 0;
    let frontier = new Set(['a']);
    while (frontier.size > 0 && hops < 50) {
      frontier = advanceImporterHop(origins, edges);
      hops++;
    }
    expect(frontier.size).toBe(0);
    expect(hops).toBeLessThan(10);
    // Every file in the cycle is reached by origin `a`, exactly once.
    expect([...origins.keys()].sort()).toEqual(['a', 'b', 'c']);
    for (const set of origins.values()) expect([...set]).toEqual(['a']);
  });

  it('advanceImporterHop returns only newly reached files (no importers -> empty frontier)', () => {
    const origins = new Map<string, Set<string>>([['a', new Set(['a'])]]);
    expect(advanceImporterHop(origins, [{ fromFile: 'x', toFile: 'unrelated' }]).size).toBe(0);
    expect([...advanceImporterHop(origins, [{ fromFile: 'r', toFile: 'a' }])]).toEqual(['r']);
  });

  it('unionFactsByOrigin gives a key only to caller files with a contributing facts row', () => {
    const origins = new Map<string, Set<string>>([
      ['caller', new Set(['caller'])],
      ['routes', new Set(['caller'])],
      ['lonely', new Set(['lonely'])],
    ]);
    const out = unionFactsByOrigin(origins, [
      { filePath: 'routes', endpoints: ['GET /x'], crons: [] },
      { filePath: 'caller', endpoints: ['GET /x', 'GET /y'], crons: ['job:z'] },
    ]);
    expect(Object.keys(out)).toEqual(['caller']);
    expect([...out.caller!.endpoints].sort()).toEqual(['GET /x', 'GET /y']);
    expect(out.caller!.crons).toEqual(['job:z']);
  });
});
