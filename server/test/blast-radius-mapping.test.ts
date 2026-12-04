import { describe, it, expect } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { buildSummary, toBlastRadius } from '../src/modules/blast-radius/helpers.js';
import { BFS_DEPTH, MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';
import { unionFactsByOrigin } from '../src/modules/repo-intel/helpers.js';
import type { BlastCallerRow, BlastResult } from '../src/modules/repo-intel/types.js';

/**
 * Flat facade result -> grouped `BlastRadius` DTO (pure, no DB).
 * Spec: specs/blast-radius.md FR-013 .. FR-018, FR-019 (pass-through), Mapping algorithm.
 */

const SVC = 'src/svc.ts';
const UTIL = 'src/util.ts';
const OTHER = 'src/other.ts';

function caller(over: Partial<BlastCallerRow> & Pick<BlastCallerRow, 'file' | 'symbol' | 'viaFile' | 'viaSymbol'>): BlastCallerRow {
  return { line: 1, rank: 0.1, ...over };
}

function result(over: Partial<BlastResult>): BlastResult {
  return {
    changedSymbols: [],
    callers: [],
    impactedEndpoints: [],
    source: 'persistent',
    indexStatus: 'full',
    ...over,
  };
}

describe('toBlastRadius', () => {
  it('groups flat callers per changed symbol with ranked callers, separate deduped endpoints/crons, counts and summary', () => {
    const out = toBlastRadius(
      result({
        changedSymbols: [{ file: SVC, name: 'createOrder', kind: 'function' }],
        callers: [
          caller({ file: 'src/b.ts', symbol: 'low', line: 7, rank: 0.2, viaFile: SVC, viaSymbol: 'createOrder' }),
          caller({ file: 'src/c.ts', symbol: 'high', line: 3, rank: 0.9, viaFile: SVC, viaSymbol: 'createOrder' }),
          // same rank as `high`, earlier file -> comes first; same file -> by line
          caller({ file: 'src/a.ts', symbol: 'tieB', line: 20, rank: 0.9, viaFile: SVC, viaSymbol: 'createOrder' }),
          caller({ file: 'src/a.ts', symbol: 'tieA', line: 5, rank: 0.9, viaFile: SVC, viaSymbol: 'createOrder' }),
        ],
        factsByFile: {
          'src/a.ts': { endpoints: ['POST /orders', 'GET /orders'], crons: ['0 * * * *'] },
          'src/b.ts': { endpoints: ['GET /orders'], crons: ['job:cleanup'] },
          'src/c.ts': { endpoints: [], crons: ['0 * * * *'] },
        },
      }),
    );

    expect(out.downstream).toHaveLength(1);
    const d = out.downstream[0]!;
    expect(d.symbol).toBe('createOrder');
    // Each caller carries its own file's facts (sorted); an empty list is omitted, not `[]`.
    const aFacts = { endpoints: ['GET /orders', 'POST /orders'], crons: ['0 * * * *'] };
    expect(d.callers).toEqual([
      { name: 'tieA', file: 'src/a.ts', line: 5, rank: 0.9, ...aFacts },
      { name: 'tieB', file: 'src/a.ts', line: 20, rank: 0.9, ...aFacts },
      { name: 'high', file: 'src/c.ts', line: 3, rank: 0.9, crons: ['0 * * * *'] },
      { name: 'low', file: 'src/b.ts', line: 7, rank: 0.2, endpoints: ['GET /orders'], crons: ['job:cleanup'] },
    ]);
    expect(d.rank).toBe(0.9);
    // endpoints and crons never mix; each is deduplicated and sorted
    expect(d.endpoints_affected).toEqual(['GET /orders', 'POST /orders']);
    expect(d.crons_affected).toEqual(['0 * * * *', 'job:cleanup']);
    expect(out.counts).toEqual({ symbols: 1, callers: 4, endpoints: 2, crons: 2 });
    expect(out.summary).toBe('1 symbol · 4 callers · 2 endpoints · 2 crons');
    expect(out.changed_symbols).toEqual([{ name: 'createOrder', file: SVC, kind: 'function' }]);
    expect(BlastRadius.safeParse(out).success).toBe(true);
  });

  it('keeps same-named symbols from two files separate and drops callers matching no changed symbol', () => {
    const out = toBlastRadius(
      result({
        changedSymbols: [
          { file: SVC, name: 'run', kind: 'function' },
          { file: UTIL, name: 'run', kind: 'function' },
        ],
        callers: [
          caller({ file: 'src/x.ts', symbol: 'callsSvcRun', viaFile: SVC, viaSymbol: 'run' }),
          caller({ file: 'src/y.ts', symbol: 'callsUtilRun', viaFile: UTIL, viaSymbol: 'run' }),
          caller({ file: 'src/z.ts', symbol: 'callsUtilRun2', viaFile: UTIL, viaSymbol: 'run' }),
          // right name, wrong declaring file
          caller({ file: 'src/q.ts', symbol: 'stray1', viaFile: OTHER, viaSymbol: 'run' }),
          // right file, unknown symbol
          caller({ file: 'src/q.ts', symbol: 'stray2', viaFile: SVC, viaSymbol: 'unknown' }),
        ],
      }),
    );

    expect(out.downstream).toHaveLength(2);
    const svc = out.downstream.find((d) => d.file === SVC)!;
    const util = out.downstream.find((d) => d.file === UTIL)!;
    expect(svc.callers.map((c) => c.name)).toEqual(['callsSvcRun']);
    expect(util.callers.map((c) => c.name).sort()).toEqual(['callsUtilRun', 'callsUtilRun2']);
    expect(out.counts).toMatchObject({ symbols: 2, callers: 3 });
    expect(JSON.stringify(out.downstream)).not.toContain('stray');
  });

  it('lists changed symbols that have no callers with empty arrays, rank 0 and no truncation', () => {
    const out = toBlastRadius(
      result({ changedSymbols: [{ file: SVC, name: 'orphan', kind: 'class' }] }),
    );

    expect(out.downstream).toEqual([
      {
        symbol: 'orphan',
        callers: [],
        endpoints_affected: [],
        crons_affected: [],
        file: SVC,
        kind: 'class',
        rank: 0,
        callers_truncated: false,
      },
    ]);
    expect(out.counts).toEqual({ symbols: 1, callers: 0, endpoints: 0, crons: 0 });
    expect(out.summary).toBe('1 symbol · 0 callers · 0 endpoints · 0 crons');
  });

  it('sorts downstream by max caller rank desc, then caller count desc, then symbol name, then file', () => {
    const syms = [
      { file: 'src/f1.ts', name: 'zeta', kind: 'function' },
      { file: 'src/f2.ts', name: 'alpha', kind: 'function' },
      { file: 'src/f3.ts', name: 'mid', kind: 'function' },
      { file: 'src/f4.ts', name: 'beta', kind: 'function' },
      { file: 'src/f6.ts', name: 'same', kind: 'function' },
      { file: 'src/f5.ts', name: 'same', kind: 'function' },
      { file: 'src/f7.ts', name: 'none', kind: 'function' },
    ];
    const via = (s: (typeof syms)[number]) => ({ viaFile: s.file, viaSymbol: s.name });
    const [zeta, alpha, mid, beta, same6, same5] = syms as [
      (typeof syms)[number], (typeof syms)[number], (typeof syms)[number], (typeof syms)[number],
      (typeof syms)[number], (typeof syms)[number],
    ];
    const out = toBlastRadius(
      result({
        changedSymbols: syms,
        callers: [
          // mid: highest max rank, a single caller
          caller({ file: 'src/c1.ts', symbol: 'c', rank: 0.9, ...via(mid) }),
          // zeta: rank 0.5, two callers -> beats the tied single-caller groups
          caller({ file: 'src/c2.ts', symbol: 'c', rank: 0.5, ...via(zeta) }),
          caller({ file: 'src/c3.ts', symbol: 'c', rank: 0.1, ...via(zeta) }),
          // alpha / beta / same*: rank 0.5, one caller -> name, then file
          caller({ file: 'src/c4.ts', symbol: 'c', rank: 0.5, ...via(beta) }),
          caller({ file: 'src/c5.ts', symbol: 'c', rank: 0.5, ...via(alpha) }),
          caller({ file: 'src/c6.ts', symbol: 'c', rank: 0.5, ...via(same6) }),
          caller({ file: 'src/c7.ts', symbol: 'c', rank: 0.5, ...via(same5) }),
        ],
      }),
    );

    expect(out.downstream.map((d) => `${d.symbol}@${d.file}`)).toEqual([
      'mid@src/f3.ts',
      'zeta@src/f1.ts',
      'alpha@src/f2.ts',
      'beta@src/f4.ts',
      'same@src/f5.ts',
      'same@src/f6.ts',
      'none@src/f7.ts',
    ]);
  });

  it('sets callers_truncated when a group reaches the limit and echoes the given limits', () => {
    const limits = { max_callers_per_symbol: 2, bfs_depth: 5 };
    const out = toBlastRadius(
      result({
        changedSymbols: [
          { file: SVC, name: 'full', kind: 'function' },
          { file: UTIL, name: 'under', kind: 'function' },
        ],
        callers: [
          caller({ file: 'src/a.ts', symbol: 'a', viaFile: SVC, viaSymbol: 'full' }),
          caller({ file: 'src/b.ts', symbol: 'b', viaFile: SVC, viaSymbol: 'full' }),
          caller({ file: 'src/c.ts', symbol: 'c', viaFile: UTIL, viaSymbol: 'under' }),
        ],
      }),
      limits,
    );

    expect(out.downstream.find((d) => d.symbol === 'full')!.callers_truncated).toBe(true);
    expect(out.downstream.find((d) => d.symbol === 'under')!.callers_truncated).toBe(false);
    expect(out.limits).toEqual(limits);
  });

  it('defaults limits to the repo-intel constants and truncates at exactly MAX_CALLERS_PER_SYMBOL', () => {
    const many = (n: number, via: string): BlastCallerRow[] =>
      Array.from({ length: n }, (_, i) =>
        caller({ file: `src/m${via}${i}.ts`, symbol: `s${i}`, viaFile: SVC, viaSymbol: via }),
      );
    const out = toBlastRadius(
      result({
        changedSymbols: [
          { file: SVC, name: 'atCap', kind: 'function' },
          { file: SVC, name: 'belowCap', kind: 'function' },
        ],
        callers: [...many(MAX_CALLERS_PER_SYMBOL, 'atCap'), ...many(MAX_CALLERS_PER_SYMBOL - 1, 'belowCap')],
      }),
    );

    expect(out.limits).toEqual({ max_callers_per_symbol: MAX_CALLERS_PER_SYMBOL, bfs_depth: BFS_DEPTH });
    expect(out.downstream.find((d) => d.symbol === 'atCap')!.callers_truncated).toBe(true);
    expect(out.downstream.find((d) => d.symbol === 'belowCap')!.callers_truncated).toBe(false);
  });

  it('treats a missing factsByFile, or a caller file without a key, as no endpoints and no crons', () => {
    const base = {
      changedSymbols: [{ file: SVC, name: 'fn', kind: 'function' }],
      callers: [
        caller({ file: 'src/has.ts', symbol: 'a', rank: 0.5, viaFile: SVC, viaSymbol: 'fn' }),
        caller({ file: 'src/none.ts', symbol: 'b', rank: 0.4, viaFile: SVC, viaSymbol: 'fn' }),
      ],
    };

    const absent = toBlastRadius(result(base));
    expect(absent.downstream[0]!.endpoints_affected).toEqual([]);
    expect(absent.downstream[0]!.crons_affected).toEqual([]);
    expect(absent.counts).toEqual({ symbols: 1, callers: 2, endpoints: 0, crons: 0 });

    const partial = toBlastRadius(
      result({ ...base, factsByFile: { 'src/has.ts': { endpoints: ['GET /x'], crons: [] } } }),
    );
    expect(partial.downstream[0]!.endpoints_affected).toEqual(['GET /x']);
    expect(partial.downstream[0]!.callers).toHaveLength(2);
  });

  it('counts endpoints and crons as the distinct union across symbols and callers as the sum', () => {
    const out = toBlastRadius(
      result({
        changedSymbols: [
          { file: SVC, name: 'one', kind: 'function' },
          { file: UTIL, name: 'two', kind: 'function' },
        ],
        callers: [
          caller({ file: 'src/a.ts', symbol: 'a', viaFile: SVC, viaSymbol: 'one' }),
          caller({ file: 'src/a.ts', symbol: 'a2', line: 9, viaFile: UTIL, viaSymbol: 'two' }),
          caller({ file: 'src/b.ts', symbol: 'b', viaFile: UTIL, viaSymbol: 'two' }),
        ],
        factsByFile: {
          'src/a.ts': { endpoints: ['GET /shared'], crons: ['job:nightly'] },
          'src/b.ts': { endpoints: ['GET /only-two'], crons: [] },
        },
      }),
    );

    // GET /shared reached from both symbols counts once; the caller file a.ts appears under both.
    expect(out.counts).toEqual({ symbols: 2, callers: 3, endpoints: 2, crons: 1 });
    expect(out.summary).toBe('2 symbols · 3 callers · 2 endpoints · 1 cron');
    expect(out.downstream.find((d) => d.symbol === 'one')!.endpoints_affected).toEqual(['GET /shared']);
    expect(out.downstream.find((d) => d.symbol === 'two')!.endpoints_affected).toEqual(['GET /only-two', 'GET /shared']);
  });

  it('passes degraded and reason through and omits them when the facade set none', () => {
    const degraded = toBlastRadius(result({ degraded: true, reason: 'index_partial' }));
    expect(degraded.degraded).toBe(true);
    expect(degraded.reason).toBe('index_partial');

    const noReason = toBlastRadius(result({ degraded: false }));
    expect(noReason.degraded).toBe(false);
    expect(noReason.reason).toBeUndefined();

    const plain = toBlastRadius(result({}));
    expect('degraded' in plain).toBe(false);
    expect('reason' in plain).toBe(false);

    const empty = toBlastRadius(result({ degraded: true, reason: 'no_data' }));
    expect(empty.counts).toEqual({ symbols: 0, callers: 0, endpoints: 0, crons: 0 });
    expect(empty.downstream).toEqual([]);
  });
});

describe('toBlastRadius — per-caller facts', () => {
  const base = {
    changedSymbols: [{ file: SVC, name: 'fn', kind: 'function' }],
    callers: [
      caller({ file: 'src/has.ts', symbol: 'a', rank: 0.5, viaFile: SVC, viaSymbol: 'fn' }),
      caller({ file: 'src/none.ts', symbol: 'b', rank: 0.4, viaFile: SVC, viaSymbol: 'fn' }),
      caller({ file: 'src/empty.ts', symbol: 'c', rank: 0.3, viaFile: SVC, viaSymbol: 'fn' }),
    ],
  };

  it('omits the endpoints/crons keys for a caller without a facts key or with empty facts', () => {
    const out = toBlastRadius(
      result({
        ...base,
        factsByFile: {
          'src/has.ts': { endpoints: ['GET /x'], crons: [] },
          'src/empty.ts': { endpoints: [], crons: [] },
        },
      }),
    );
    const [has, none, empty] = out.downstream[0]!.callers as [
      Record<string, unknown>, Record<string, unknown>, Record<string, unknown>,
    ];

    expect(has).toEqual({ name: 'a', file: 'src/has.ts', line: 1, rank: 0.5, endpoints: ['GET /x'] });
    expect('crons' in has).toBe(false);
    // keys absent entirely (not undefined, not [])
    expect(Object.keys(none).sort()).toEqual(['file', 'line', 'name', 'rank']);
    expect(Object.keys(empty).sort()).toEqual(['file', 'line', 'name', 'rank']);
  });

  it('sorts each caller list of facts and does not mutate the facts input', () => {
    const facts = { endpoints: ['POST /z', 'GET /a', 'GET /m'], crons: ['job:b', '0 * * * *'] };
    const out = toBlastRadius(result({ ...base, factsByFile: { 'src/has.ts': facts } }));

    const has = out.downstream[0]!.callers.find((c) => c.file === 'src/has.ts')!;
    expect(has.endpoints).toEqual(['GET /a', 'GET /m', 'POST /z']);
    expect(has.crons).toEqual(['0 * * * *', 'job:b']);
    expect(facts.endpoints).toEqual(['POST /z', 'GET /a', 'GET /m']);
  });

  it('emits deduped per-caller facts when the caller file and its importer share an endpoint (facade facts -> DTO)', () => {
    // routes.ts imports has.ts: the caller inherits routes.ts facts on top of its own.
    const origins = new Map<string, Set<string>>([
      ['src/has.ts', new Set(['src/has.ts'])],
      ['src/routes.ts', new Set(['src/has.ts'])],
    ]);
    const factsByFile = unionFactsByOrigin(origins, [
      { filePath: 'src/has.ts', endpoints: ['POST /b', 'GET /a'], crons: ['job:x'] },
      { filePath: 'src/routes.ts', endpoints: ['GET /a', 'POST /b'], crons: ['job:x'] },
    ]);

    const out = toBlastRadius(result({ ...base, factsByFile }));

    const has = out.downstream[0]!.callers.find((c) => c.file === 'src/has.ts')!;
    expect(has.endpoints).toEqual(['GET /a', 'POST /b']);
    expect(has.crons).toEqual(['job:x']);
  });

  it('keeps per-caller facts distinct while the symbol-level lists stay their sorted deduped union', () => {
    const out = toBlastRadius(
      result({
        ...base,
        factsByFile: {
          'src/has.ts': { endpoints: ['GET /shared', 'GET /only-has'], crons: [] },
          'src/none.ts': { endpoints: ['GET /shared'], crons: ['job:n'] },
        },
      }),
    );
    const d = out.downstream[0]!;

    expect(d.callers.find((c) => c.file === 'src/has.ts')!.endpoints).toEqual(['GET /only-has', 'GET /shared']);
    expect(d.callers.find((c) => c.file === 'src/none.ts')!.endpoints).toEqual(['GET /shared']);
    expect(d.endpoints_affected).toEqual(['GET /only-has', 'GET /shared']);
    expect(d.crons_affected).toEqual(['job:n']);
    expect(out.counts.endpoints).toBe(2);
  });

  it('produces a payload that passes the BlastRadius contract, with and without facts', () => {
    const withFacts = toBlastRadius(
      result({
        ...base,
        factsByFile: { 'src/has.ts': { endpoints: ['GET /x'], crons: ['job:y'] } },
      }),
    );
    const without = toBlastRadius(result(base));

    expect(BlastRadius.safeParse(withFacts).success).toBe(true);
    expect(BlastRadius.safeParse(without).success).toBe(true);
    // the contract round-trips the optional fields instead of stripping them
    const parsed = BlastRadius.parse(withFacts);
    expect(parsed.downstream[0]!.callers[0]).toMatchObject({ endpoints: ['GET /x'], crons: ['job:y'] });
  });
});

describe('buildSummary', () => {
  it('joins the four counts with a middle dot', () => {
    expect(buildSummary({ symbols: 3, callers: 5, endpoints: 2, crons: 1 })).toBe(
      '3 symbols · 5 callers · 2 endpoints · 1 cron',
    );
  });

  it('uses the singular at exactly 1 and the plural at 0 and 2', () => {
    expect(buildSummary({ symbols: 1, callers: 1, endpoints: 1, crons: 1 })).toBe(
      '1 symbol · 1 caller · 1 endpoint · 1 cron',
    );
    expect(buildSummary({ symbols: 0, callers: 0, endpoints: 0, crons: 0 })).toBe(
      '0 symbols · 0 callers · 0 endpoints · 0 crons',
    );
    expect(buildSummary({ symbols: 2, callers: 0, endpoints: 1, crons: 2 })).toBe(
      '2 symbols · 0 callers · 1 endpoint · 2 crons',
    );
  });
});
