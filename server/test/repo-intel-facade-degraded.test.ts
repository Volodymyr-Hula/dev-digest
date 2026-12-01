import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { RepoBasics } from '../src/modules/repo-intel/repository.js';
import type { IndexState } from '../src/modules/repo-intel/types.js';

/**
 * T1.4 — Facade degraded contract (acceptance #10).
 *
 * When `repoIntelEnabled=false` (opt-out; the default is now ON), every facade
 * method MUST return a safe degraded value WITHOUT throwing. Consumers (run-executor,
 * blast, hooks) downgrade to their pre-T1.3 behavior on these returns; if any
 * method threw or returned malformed shape, every consumer would crash.
 *
 * No Postgres, no clone. The service's `repo` (RepoIntelRepository) is patched
 * to return null/[] so we exercise the degraded paths cleanly.
 */

function buildDegradedService(opts: {
  flag: boolean;
  basics?: RepoBasics | null;
  indexStateRow?: IndexState | null;
  /** Extra / replacement repository reads (e.g. the persistent blast reads). */
  repoOverrides?: Record<string, unknown>;
}): RepoIntelService {
  const container = {
    config: { repoIntelEnabled: opts.flag },
    db: {} as never,
    // codeIndex is reached by getBlastRadius; we stub minimal behaviour.
    codeIndex: {
      symbols: async () => [],
      references: async () => [],
    } as never,
  } as never;
  const svc = new RepoIntelService(container);
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    getRepoBasics: async () => opts.basics ?? null,
    tryGetIndexState: async () => opts.indexStateRow ?? null,
    getCachedSymbols: async () => [],
    getCachedSymbolsForFiles: async () => [],
    getCachedReferencesTo: async () => [],
    ...opts.repoOverrides,
  };
  return svc;
}

function indexState(status: IndexState['status'], extra: Partial<IndexState> = {}): IndexState {
  return {
    repoId: 'r1',
    status,
    filesIndexed: 3,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: 'abc123',
    indexerVersion: 2,
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...extra,
  };
}

/** Persistent-path reads: one changed symbol `A` in src/a.ts with one resolved caller. */
const persistentReads = {
  getSymbolRows: async (_repoId: string, paths: string[]) =>
    paths.includes('src/a.ts')
      ? [{ path: 'src/a.ts', name: 'A', kind: 'function', line: 1, endLine: 9, exported: true, signature: null }]
      : [],
  getResolvedCallers: async () => [
    { fromPath: 'src/x.ts', toSymbol: 'A', declFile: 'src/a.ts', line: 4, rank: 0.5 },
  ],
  getImporters: async () => [],
  getFileFacts: async () => [],
};

describe('RepoIntel facade — degraded contract (flag off)', () => {
  it('getUnresolvedReferences → [] when repoIntelEnabled=false', async () => {
    const svc = buildDegradedService({ flag: false });
    await expect(svc.getUnresolvedReferences('r1', ['a.ts'])).resolves.toEqual([]);
  });

  it('getCallerSignatures → [] when repoIntelEnabled=false', async () => {
    const svc = buildDegradedService({ flag: false });
    await expect(svc.getCallerSignatures('r1', ['a.ts'])).resolves.toEqual([]);
  });

  it('getBlastRadius → degraded-but-valid shape, reason flag_off, indexStatus none (never throws)', async () => {
    const svc = buildDegradedService({ flag: false, basics: null });
    const blast = await svc.getBlastRadius('r1', ['a.ts']);
    // Shape (every key present, arrays where arrays go) — consumers assume this.
    expect(Array.isArray(blast.changedSymbols)).toBe(true);
    expect(Array.isArray(blast.callers)).toBe(true);
    expect(Array.isArray(blast.impactedEndpoints)).toBe(true);
    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe('flag_off');
    expect(blast.source).toBe('fallback');
    expect(blast.indexStatus).toBe('none');
  });

  it('getBlastRadius: the flag outranks a healthy index row (flag_off, not served from the index)', async () => {
    const svc = buildDegradedService({
      flag: false,
      indexStateRow: indexState('full'),
      repoOverrides: persistentReads,
    });
    const blast = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(blast.reason).toBe('flag_off');
    expect(blast.source).toBe('fallback');
    expect(blast.indexStatus).toBe('none');
    expect(blast.callers).toEqual([]);
  });

  it('getIndexState → degraded row (never throws) when no row exists', async () => {
    const svc = buildDegradedService({ flag: false, indexStateRow: null });
    const state = await svc.getIndexState('r1');
    // Always-present fields the UI / dashboard rely on (client bind).
    expect(state.repoId).toBe('r1');
    expect(state.status).toBe('degraded');
    expect(state.filesIndexed).toBe(0);
    expect(state.filesSkipped).toBe(0);
    expect(state.lastIndexedSha).toBe(''); // empty string, not undefined — JSON-safe
    expect(state.indexerVersion).toBeGreaterThanOrEqual(1);
    expect(state.updatedAt instanceof Date).toBe(true);
    expect(state.degraded).toBe(true);
  });

  it('getRepoMap → degraded ({ text:"", tokens:0, cached:false, degraded:true })', async () => {
    const svc = buildDegradedService({ flag: false });
    const map = await svc.getRepoMap('r1');
    expect(map.text).toBe('');
    expect(map.tokens).toBe(0);
    expect(map.cached).toBe(false);
    expect(map.degraded).toBe(true);
  });

  it('getFileRank / getSymbolsInFiles / getConventionSamples / getTopFilesByRank / getCriticalPaths → []', async () => {
    const svc = buildDegradedService({ flag: false });
    await expect(svc.getFileRank('r1', ['a.ts'])).resolves.toEqual([]);
    await expect(svc.getSymbolsInFiles('r1', ['a.ts'])).resolves.toEqual([]);
    await expect(svc.getConventionSamples('r1', 12)).resolves.toEqual([]);
    await expect(svc.getTopFilesByRank('r1', 7)).resolves.toEqual([]);
    await expect(svc.getCriticalPaths('r1')).resolves.toEqual([]);
  });

  it('indexRepo / refreshIndex → degraded T1 skeleton (never throws)', async () => {
    const svc = buildDegradedService({ flag: false });
    const a = await svc.indexRepo('r1');
    const b = await svc.refreshIndex('r1');
    expect(a.status).toBe('degraded');
    expect(b.status).toBe('degraded');
    expect(a.filesIndexed).toBe(0);
    expect(b.filesIndexed).toBe(0);
  });
});

describe('RepoIntel facade — degraded contract (flag on, but no data)', () => {
  it('getCallerSignatures with no clone → [] (graceful degrade, no throw)', async () => {
    const svc = buildDegradedService({ flag: true, basics: { id: 'r1', owner: 'a', name: 'b', clonePath: null } });
    await expect(svc.getCallerSignatures('r1', ['a.ts'])).resolves.toEqual([]);
  });

  it('getUnresolvedReferences with no clone → []', async () => {
    const svc = buildDegradedService({ flag: true, basics: { id: 'r1', owner: 'a', name: 'b', clonePath: null } });
    await expect(svc.getUnresolvedReferences('r1', ['a.ts'])).resolves.toEqual([]);
  });

  it('getCallerSignatures with empty changedFiles → []', async () => {
    const svc = buildDegradedService({ flag: true, basics: { id: 'r1', owner: 'a', name: 'b', clonePath: '/tmp' } });
    await expect(svc.getCallerSignatures('r1', [])).resolves.toEqual([]);
  });
});

describe('RepoIntel facade — getBlastRadius exact reasons (flag on)', () => {
  const basics: RepoBasics = { id: 'r1', owner: 'a', name: 'b', defaultBranch: 'main', clonePath: null };

  it.each([
    ['failed row without a stamped reason', indexState('failed'), 'index_failed', 'failed'],
    ['degraded row without a stamped reason', indexState('degraded'), 'index_failed', 'degraded'],
    ['degraded row stamped no_data (no clone)', indexState('degraded', { degradedReason: 'no_data' }), 'no_data', 'degraded'],
  ] as const)('%s → %s, served by the fallback', async (_name, row, reason, status) => {
    const svc = buildDegradedService({ flag: true, basics, indexStateRow: row });
    const blast = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe(reason);
    expect(blast.source).toBe('fallback');
    expect(blast.indexStatus).toBe(status);
  });

  it('no index row → no_data, indexStatus none', async () => {
    const svc = buildDegradedService({ flag: true, basics, indexStateRow: null });
    const blast = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe('no_data');
    expect(blast.source).toBe('fallback');
    expect(blast.indexStatus).toBe('none');
  });

  it('partial index → persistent data WITH degraded: true, reason index_partial', async () => {
    const svc = buildDegradedService({
      flag: true,
      basics,
      indexStateRow: indexState('partial'),
      repoOverrides: persistentReads,
    });
    const blast = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe('index_partial');
    expect(blast.source).toBe('persistent');
    expect(blast.indexStatus).toBe('partial');
    // Data is still served, not dropped.
    expect(blast.changedSymbols).toEqual([{ file: 'src/a.ts', name: 'A', kind: 'function' }]);
    expect(blast.callers).toHaveLength(1);
    expect(blast.callers[0]).toMatchObject({ file: 'src/x.ts', viaSymbol: 'A', viaFile: 'src/a.ts' });
  });

  it('full index → not degraded, no reason, source persistent', async () => {
    const svc = buildDegradedService({
      flag: true,
      basics,
      indexStateRow: indexState('full'),
      repoOverrides: persistentReads,
    });
    const blast = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(blast.degraded).toBe(false);
    expect(blast.reason).toBeUndefined();
    expect(blast.source).toBe('persistent');
    expect(blast.indexStatus).toBe('full');
    expect(blast.callers).toHaveLength(1);
  });
});
