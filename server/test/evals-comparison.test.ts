import { describe, it, expect } from 'vitest';
import type { EvalRunConfig, EvalRunSkill } from '@devdigest/shared';
import { compareResults, diffConfig } from '../src/modules/evals/comparison.js';
import { EvalsService } from '../src/modules/evals/service.js';
import type { EvalsRepository } from '../src/modules/evals/repository.js';
import type { ResultSummaryRow, RunSummaryRow } from '../src/modules/evals/types.js';
import { ConflictError, NotFoundError } from '../src/platform/errors.js';

/**
 * Run comparison (spec: specs/agent-evals.md AC-101..AC-104, AC-108, AC-110, EC-15, EC-16).
 * Pure functions plus `EvalsService.compare` over an in-memory fake repository.
 */

// ---- result rows --------------------------------------------------------------

type Counts = Partial<Pick<ResultSummaryRow, 'tp' | 'fp' | 'fn' | 'kept' | 'dropped'>>;

function result(
  caseId: string,
  contentHash: string,
  status: ResultSummaryRow['status'],
  counts: Counts = {},
): ResultSummaryRow {
  return {
    runId: 'run',
    caseId,
    caseName: `Case ${caseId}`,
    contentHash,
    status,
    tp: 0,
    fp: 0,
    fn: 0,
    unlabelled: 0,
    kept: 0,
    dropped: 0,
    error: status === 'errored' ? 'boom' : null,
    durationMs: 10,
    costUsd: null,
    finishedAt: new Date('2026-01-15T12:00:00Z'),
    ...counts,
  };
}
/** A passed must_find case (one TP) and a failed one (one FN). */
const passed = (id: string, hash: string) => result(id, hash, 'passed', { tp: 1, kept: 1 });
const failed = (id: string, hash: string) => result(id, hash, 'failed', { fn: 1 });
const errored = (id: string, hash: string) => result(id, hash, 'errored');

describe('compareResults', () => {
  it('AC-102 / AC-110: only cases present in both runs count; metrics, deltas in pp, regressed and fixed follow', () => {
    // A: passes in both. B: fails in base, passes in target (fixed). C: only in base. D: only in target.
    const base = [passed('A', 'hA'), failed('B', 'hB'), passed('C', 'hC')];
    const target = [passed('A', 'hA'), passed('B', 'hB'), failed('D', 'hD')];

    const cmp = compareResults(base, target);

    // Two common cases: A and B.
    expect(cmp.common_cases).toBe(2);
    // Base recall over A, B = 1 TP / (1 TP + 1 FN) = 0.5; target = 2/2 = 1. C and D leave no trace.
    expect(cmp.base_metrics?.recall).toBe(0.5);
    expect(cmp.target_metrics?.recall).toBe(1);
    // Delta is in percentage points: 1 - 0.5 = 50 pt.
    expect(cmp.deltas_pp?.recall).toBeCloseTo(50, 6);
    // B went failed → passed; nothing went the other way.
    expect(cmp.fixed).toEqual([{ case_id: 'B', name: 'Case B' }]);
    expect(cmp.regressed).toEqual([]);
  });

  it('AC-110: a case that passed in the base and fails in the target is listed as regressed, not fixed', () => {
    const cmp = compareResults(
      [passed('A', 'hA'), failed('B', 'hB')],
      [failed('A', 'hA'), failed('B', 'hB')],
    );

    expect(cmp.regressed).toEqual([{ case_id: 'A', name: 'Case A' }]);
    expect(cmp.fixed).toEqual([]);
    // Delta is negative: recall fell from 1/2 to 0.
    expect(cmp.deltas_pp?.recall).toBeCloseTo(-50, 6);
  });

  it('AC-102: a case with the same id but changed content is not a common case', () => {
    // Same case id, different content hash: the two runs did not solve the same task.
    const cmp = compareResults([passed('A', 'h-old')], [failed('A', 'h-new')]);

    expect(cmp.common_cases).toBe(0);
    expect(cmp.regressed).toEqual([]);
  });

  it('AC-102 / EC-16: a case errored on either side is left out of both runs\' metrics', () => {
    const base = [passed('A', 'hA'), errored('B', 'hB'), passed('C', 'hC')];
    const target = [passed('A', 'hA'), passed('B', 'hB'), errored('C', 'hC')];

    const cmp = compareResults(base, target);

    // Only A is scored in both; B errored in base and C errored in target.
    expect(cmp.common_cases).toBe(1);
    expect(cmp.base_metrics?.recall).toBe(1);
    expect(cmp.target_metrics?.recall).toBe(1);
    expect(cmp.deltas_pp?.recall).toBe(0);
  });

  it('AC-104 / EC-15: no common scored case gives no metrics and no deltas, and no changed cases', () => {
    const cmp = compareResults([passed('A', 'hA')], [passed('B', 'hB')]);

    expect(cmp).toEqual({
      common_cases: 0,
      base_metrics: null,
      target_metrics: null,
      deltas_pp: null,
      regressed: [],
      fixed: [],
    });
    // Empty inputs behave the same.
    expect(compareResults([], []).common_cases).toBe(0);
  });

  it('AC-102: equal-content duplicates pair by case id first, so a reordered run does not invent changes', () => {
    // Two cases with identical content (same hash), listed in the opposite order in the target.
    const base = [passed('c1', 'same'), failed('c2', 'same')];
    const target = [failed('c2', 'same'), passed('c1', 'same')];

    const cmp = compareResults(base, target);

    // c1 is compared with c1 and c2 with c2: nothing regressed or fixed.
    expect(cmp.common_cases).toBe(2);
    expect(cmp.regressed).toEqual([]);
    expect(cmp.fixed).toEqual([]);
  });

  it('AC-102: with fewer duplicates in the target, the one with the same case id is the one that pairs', () => {
    // The base has two cases of equal content; the target kept only c2 (and it now passes).
    const cmp = compareResults([passed('c1', 'same'), failed('c2', 'same')], [passed('c2', 'same')]);

    // One common case: c2 against c2 (failed → passed), not c1 against c2.
    expect(cmp.common_cases).toBe(1);
    expect(cmp.fixed).toEqual([{ case_id: 'c2', name: 'Case c2' }]);
    expect(cmp.regressed).toEqual([]);
  });

  it('AC-102: a case deleted and created again with the same content (new id) still pairs by content', () => {
    const cmp = compareResults([failed('old-id', 'same')], [passed('new-id', 'same')]);

    // Paired by content; the changed outcome is reported under the target's id.
    expect(cmp.common_cases).toBe(1);
    expect(cmp.fixed).toEqual([{ case_id: 'new-id', name: 'Case new-id' }]);
  });

  it('AC-076 / AC-102: a metric without a denominator on the common cases has no value and no delta', () => {
    // Only must_not_flag-like results (no TP/FN): recall has no denominator.
    const cmp = compareResults(
      [result('A', 'hA', 'passed')],
      [result('A', 'hA', 'passed')],
    );

    expect(cmp.common_cases).toBe(1);
    expect(cmp.base_metrics?.recall).toBeNull();
    expect(cmp.deltas_pp?.recall).toBeNull();
  });
});

// ---- diffConfig ---------------------------------------------------------------

const skill = (id: string, version = 1, over: Partial<EvalRunSkill> = {}): EvalRunSkill => ({
  id,
  name: `skill-${id}`,
  version,
  body: `body ${id}`,
  trusted: true,
  ...over,
});
const config = (over: Partial<EvalRunConfig> = {}): EvalRunConfig => ({
  provider: 'openrouter',
  model: 'm1',
  strategy: 'auto',
  system_prompt: 'prompt',
  skills: [],
  ...over,
});

describe('diffConfig', () => {
  it('AC-108: identical configurations have no changes, even when only the prompt differs (it has its own diff)', () => {
    const skills = [skill('a'), skill('b')];

    expect(diffConfig(config({ skills }), config({ skills }))).toEqual([]);
    expect(
      diffConfig(config({ system_prompt: 'one' }), config({ system_prompt: 'two' })),
    ).toEqual([]);
  });

  it('AC-108: provider, model and strategy changes list from and to', () => {
    const changes = diffConfig(
      config({ provider: 'openrouter', model: 'm1', strategy: 'auto' }),
      config({ provider: 'anthropic', model: 'm2', strategy: 'map-reduce' }),
    );

    expect(changes).toEqual([
      { kind: 'provider', from: 'openrouter', to: 'anthropic' },
      { kind: 'model', from: 'm1', to: 'm2' },
      { kind: 'strategy', from: 'auto', to: 'map-reduce' },
    ]);
  });

  it('AC-108: an added and a removed skill are listed with name and version', () => {
    const changes = diffConfig(
      config({ skills: [skill('keep'), skill('gone', 3)] }),
      config({ skills: [skill('keep'), skill('new', 2)] }),
    );

    expect(changes).toEqual(
      expect.arrayContaining([
        { kind: 'skill_added', name: 'skill-new', version: 2 },
        { kind: 'skill_removed', name: 'skill-gone', version: 3 },
      ]),
    );
    // Keeping a skill and swapping others is not a reorder.
    expect(changes).toHaveLength(2);
  });

  it('AC-108: a skill whose version changed is listed with both versions', () => {
    const changes = diffConfig(
      config({ skills: [skill('a', 1)] }),
      config({ skills: [skill('a', 4)] }),
    );

    expect(changes).toEqual([{ kind: 'skill_version', name: 'skill-a', from: 1, to: 4 }]);
  });

  it('AC-108: the same skills in another order are reported as reordered', () => {
    const changes = diffConfig(
      config({ skills: [skill('a'), skill('b'), skill('c')] }),
      config({ skills: [skill('c'), skill('a'), skill('b')] }),
    );

    expect(changes).toEqual([{ kind: 'skills_reordered' }]);
  });

  it('AC-108: adding or removing a skill alone is not a reorder of the others', () => {
    // Relative order of a, b is the same on both sides.
    const added = diffConfig(
      config({ skills: [skill('a'), skill('b')] }),
      config({ skills: [skill('a'), skill('x'), skill('b')] }),
    );
    const removed = diffConfig(
      config({ skills: [skill('a'), skill('x'), skill('b')] }),
      config({ skills: [skill('a'), skill('b')] }),
    );

    expect(added).toEqual([{ kind: 'skill_added', name: 'skill-x', version: 1 }]);
    expect(removed).toEqual([{ kind: 'skill_removed', name: 'skill-x', version: 1 }]);
  });

  it('AC-108: a swap of two skills combined with a version change reports both changes', () => {
    const changes = diffConfig(
      config({ skills: [skill('a', 1), skill('b', 1)] }),
      config({ skills: [skill('b', 1), skill('a', 2)] }),
    );

    expect(changes).toEqual(
      expect.arrayContaining([
        { kind: 'skill_version', name: 'skill-a', from: 1, to: 2 },
        { kind: 'skills_reordered' },
      ]),
    );
    expect(changes).toHaveLength(2);
  });
});

// ---- EvalsService.compare: args in either order (AC-101) ---------------------------

const WS = 'ws-1';

function runRow(over: Partial<RunSummaryRow> & { id: string }): RunSummaryRow {
  return {
    agentId: 'agent-1',
    agentName: 'Agent',
    kind: 'set',
    status: 'completed',
    ranAt: new Date('2026-01-10T10:00:00Z'),
    agentVersion: 1,
    provider: 'openrouter',
    model: 'm1',
    skillsChanged: false,
    datasetVersion: 1,
    trials: 1,
    executionsDone: 2,
    executionsTotal: 2,
    invalidCitations: 0,
    unlabelled: 0,
    casesPassed: 1,
    casesScored: 2,
    casesErrored: 0,
    casesTotal: 2,
    recall: 0.5,
    precision: 1,
    citationAccuracy: 1,
    durationMs: 1000,
    costUsd: 0.5,
    error: null,
    ...over,
  };
}

/** Only what `compare` reads from the repository. */
function fakeRepo(
  runs: RunSummaryRow[],
  configs: Record<string, EvalRunConfig>,
  results: Record<string, ResultSummaryRow[]>,
) {
  return {
    getRun: async (_ws: string, id: string) => runs.find((r) => r.id === id),
    getRunConfig: async (id: string) => configs[id],
    resultSummaries: async (id: string) => results[id] ?? [],
  };
}

function serviceOf(repo: ReturnType<typeof fakeRepo>): EvalsService {
  return new EvalsService({
    repo: repo as unknown as EvalsRepository,
    reviews: {
      findingContext: async () => undefined,
      getPrFiles: async () => [],
    },
    llm: async () => {
      throw new Error('compare must not call a model');
    },
  });
}

describe('EvalsService.compare', () => {
  const older = runRow({ id: 'older', ranAt: new Date('2026-01-10T10:00:00Z'), costUsd: 0.5, datasetVersion: 1 });
  const newer = runRow({ id: 'newer', ranAt: new Date('2026-01-12T10:00:00Z'), costUsd: 0.75, datasetVersion: 1 });
  const configs = {
    older: config({ system_prompt: 'old prompt', model: 'm1' }),
    newer: config({ system_prompt: 'new prompt', model: 'm2' }),
  };
  const results = {
    older: [passed('A', 'hA'), failed('B', 'hB')],
    newer: [passed('A', 'hA'), passed('B', 'hB')],
  };

  it('AC-101: the older run is the base and the newer the target, whichever id comes first', async () => {
    const service = serviceOf(fakeRepo([older, newer], configs, results));

    const forward = await service.compare(WS, 'older', 'newer');
    const swapped = await service.compare(WS, 'newer', 'older');

    // Both argument orders give the same comparison, with the older run as base.
    expect(swapped).toEqual(forward);
    expect(forward.base.id).toBe('older');
    expect(forward.target.id).toBe('newer');
    expect(forward.base_prompt).toBe('old prompt');
    expect(forward.target_prompt).toBe('new prompt');
    // Metrics follow the same direction: recall rose from 0.5 to 1.
    expect(forward.deltas_pp?.recall).toBeCloseTo(50, 6);
    expect(forward.fixed).toEqual([{ case_id: 'B', name: 'Case B' }]);
    // The model change comes from the stored configurations.
    expect(forward.config_changes).toEqual([{ kind: 'model', from: 'm1', to: 'm2' }]);
    // Cost delta is target minus base.
    expect(forward.cost_delta_usd).toBeCloseTo(0.25, 10);
    expect(forward.dataset_mismatch).toBe(false);
  });

  it('AC-103: runs of different dataset versions are flagged as a mismatch', async () => {
    const v2 = runRow({ id: 'newer', ranAt: new Date('2026-01-12T10:00:00Z'), datasetVersion: 2 });
    const service = serviceOf(fakeRepo([older, v2], configs, results));

    const cmp = await service.compare(WS, 'older', 'newer');

    expect(cmp.dataset_mismatch).toBe(true);
    // The warning needs both versions and the common-case count.
    expect(cmp.base.dataset_version).toBe(1);
    expect(cmp.target.dataset_version).toBe(2);
    expect(cmp.common_cases).toBe(2);
  });

  it('AC-092: an unknown cost on either run leaves the cost delta empty', async () => {
    const free = runRow({ id: 'newer', ranAt: new Date('2026-01-12T10:00:00Z'), costUsd: null });
    const service = serviceOf(fakeRepo([older, free], configs, results));

    expect((await service.compare(WS, 'older', 'newer')).cost_delta_usd).toBeNull();
  });

  it('AC-104: a partial run can be compared, and no common cases gives metrics null', async () => {
    const partial = runRow({ id: 'newer', status: 'partial', ranAt: new Date('2026-01-12T10:00:00Z') });
    const service = serviceOf(
      fakeRepo([older, partial], configs, { older: [passed('A', 'hA')], newer: [passed('Z', 'hZ')] }),
    );

    const cmp = await service.compare(WS, 'older', 'newer');

    expect(cmp.common_cases).toBe(0);
    expect(cmp.base_metrics).toBeNull();
    expect(cmp.deltas_pp).toBeNull();
  });

  it('AC-101: runs of two agents cannot be compared (409)', async () => {
    const other = runRow({ id: 'newer', agentId: 'agent-2', ranAt: new Date('2026-01-12T10:00:00Z') });
    const service = serviceOf(fakeRepo([older, other], configs, results));

    await expect(service.compare(WS, 'older', 'newer')).rejects.toBeInstanceOf(ConflictError);
  });

  it.each(['running', 'failed', 'cancelled'] as const)(
    'AC-101: a %s run cannot be compared (409)',
    async (status) => {
      const bad = runRow({ id: 'newer', status, ranAt: new Date('2026-01-12T10:00:00Z') });
      const service = serviceOf(fakeRepo([older, bad], configs, results));

      await expect(service.compare(WS, 'older', 'newer')).rejects.toBeInstanceOf(ConflictError);
      await expect(service.compare(WS, 'newer', 'older')).rejects.toBeInstanceOf(ConflictError);
    },
  );

  it('AC-101: an unknown run id is a 404', async () => {
    const service = serviceOf(fakeRepo([older], configs, results));

    await expect(service.compare(WS, 'older', 'missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});
