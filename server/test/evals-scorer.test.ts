import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import type { EvalExpectation, Finding } from '@devdigest/shared';
import {
  matches,
  poolMetrics,
  runStatus,
  scoreCase,
  scoreTrial,
  sumCounts,
  type TrialScore,
} from '../src/modules/evals/scorer.js';
import type { ScoreCounts } from '../src/modules/evals/types.js';

/**
 * The eval scoring rule (spec: specs/agent-evals.md AC-070..AC-076, EC-10..EC-12, NFR-04).
 * Pure functions over already-grounded findings: no model, no I/O.
 */

const finding = (over: Partial<Finding> = {}): Finding => ({
  id: 'f1',
  severity: 'WARNING',
  category: 'bug',
  title: 'Title',
  file: 'a.ts',
  start_line: 10,
  end_line: 12,
  rationale: 'Because',
  confidence: 0.9,
  ...over,
});

const mustFind = (start_line: number, end_line: number, file = 'a.ts'): EvalExpectation => ({
  type: 'must_find',
  file,
  start_line,
  end_line,
});
const mustNotFlag = (start_line: number, end_line: number, file = 'a.ts'): EvalExpectation => ({
  type: 'must_not_flag',
  file,
  start_line,
  end_line,
});
const WHOLE: EvalExpectation = { type: 'must_not_flag', whole_diff: true };

const counts = (over: Partial<ScoreCounts> = {}): ScoreCounts => ({
  tp: 0,
  fp: 0,
  fn: 0,
  unlabelled: 0,
  kept: 0,
  dropped: 0,
  ...over,
});

const trial = (over: Partial<ScoreCounts>, passed = true): TrialScore => ({
  counts: counts(over),
  passed,
  findings: [],
});

describe('matches', () => {
  it('AC-070: same file and at least one shared line matches, also on the touching edge lines', () => {
    const exp = mustFind(10, 12);

    // Edge lines count: 12 shares line 12 and 10 shares line 10.
    expect(matches(finding({ start_line: 12, end_line: 20 }), exp)).toBe(true);
    expect(matches(finding({ start_line: 1, end_line: 10 }), exp)).toBe(true);
    // One line before or after the range shares nothing.
    expect(matches(finding({ start_line: 1, end_line: 9 }), exp)).toBe(false);
    expect(matches(finding({ start_line: 13, end_line: 20 }), exp)).toBe(false);
  });

  it('AC-070: a finding in another file never matches, even on the same lines', () => {
    expect(matches(finding({ file: 'b.ts', start_line: 10, end_line: 12 }), mustFind(10, 12))).toBe(
      false,
    );
  });

  it('AC-070: a finding whose lines are swapped (start > end) still matches by its real range', () => {
    // The grounding gate sorts the lines as well; the scorer must agree with it.
    expect(matches(finding({ start_line: 18, end_line: 11 }), mustFind(10, 12))).toBe(true);
    expect(matches(finding({ start_line: 30, end_line: 20 }), mustFind(10, 12))).toBe(false);
  });

  it('AC-072: a whole-diff expectation matches every finding', () => {
    expect(matches(finding({ file: 'zzz.ts', start_line: 999, end_line: 999 }), WHOLE)).toBe(true);
  });
});

describe('scoreTrial', () => {
  it('AC-070: a must_find with a kept finding on the range is one true positive and passes', () => {
    const score = scoreTrial(mustFind(10, 12), [finding({ start_line: 11, end_line: 11 })], []);

    // One TP; nothing missed, nothing wrong, nothing unlabelled.
    expect(score.counts).toEqual(counts({ tp: 1, kept: 1 }));
    expect(score.passed).toBe(true);
    expect(score.findings.map((f) => f.outcome)).toEqual(['matched']);
  });

  it('AC-070 / EC-12: several findings on one expected place are still one true positive, none FP or unlabelled', () => {
    const kept = [
      finding({ id: 'a', start_line: 10, end_line: 10 }),
      finding({ id: 'b', start_line: 11, end_line: 12 }),
      finding({ id: 'c', start_line: 5, end_line: 30 }),
    ];

    const score = scoreTrial(mustFind(10, 12), kept, []);

    // Three hits collapse to a single TP, and no hit leaks into fp or unlabelled.
    expect(score.counts).toEqual(counts({ tp: 1, kept: 3 }));
    expect(score.findings.map((f) => f.outcome)).toEqual(['matched', 'matched', 'matched']);
    expect(score.passed).toBe(true);
  });

  it('AC-071 / EC-10: a must_find with no finding at all is one false negative and fails', () => {
    const score = scoreTrial(mustFind(10, 12), [], []);

    // The agent reported nothing: FN 1, no findings, run fails the case.
    expect(score.counts).toEqual(counts({ fn: 1 }));
    expect(score.passed).toBe(false);
    expect(score.findings).toEqual([]);
  });

  it('AC-071 / AC-073: findings elsewhere do not satisfy a must_find; they are unlabelled', () => {
    const kept = [
      finding({ id: 'other-lines', start_line: 40, end_line: 41 }),
      finding({ id: 'other-file', file: 'b.ts', start_line: 10, end_line: 12 }),
    ];

    const score = scoreTrial(mustFind(10, 12), kept, []);

    // FN 1 because nothing hits; both kept findings are unlabelled and change neither recall nor precision.
    expect(score.counts).toEqual(counts({ fn: 1, unlabelled: 2, kept: 2 }));
    expect(score.findings.map((f) => f.outcome)).toEqual(['unlabelled', 'unlabelled']);
    expect(score.passed).toBe(false);
  });

  it('AC-073: an unrelated kept finding next to a hit is unlabelled and does not fail the case', () => {
    const kept = [finding({ id: 'hit', start_line: 10, end_line: 10 }), finding({ id: 'x', start_line: 80, end_line: 81 })];

    const score = scoreTrial(mustFind(10, 12), kept, []);

    // TP 1, fp 0, unlabelled 1: the extra finding is neutral.
    expect(score.counts).toEqual(counts({ tp: 1, unlabelled: 1, kept: 2 }));
    expect(score.findings.map((f) => f.outcome)).toEqual(['matched', 'unlabelled']);
    expect(score.passed).toBe(true);
  });

  it('AC-072: each kept finding on a must_not_flag range is a false positive and the case fails', () => {
    const kept = [
      finding({ id: 'a', start_line: 10, end_line: 11 }),
      finding({ id: 'b', start_line: 12, end_line: 12 }),
      finding({ id: 'c', start_line: 50, end_line: 51 }),
    ];

    const score = scoreTrial(mustNotFlag(10, 12), kept, []);

    // Two findings touch the forbidden range (FP 2); the third is unlabelled; no TP/FN exist for this type.
    expect(score.counts).toEqual(counts({ fp: 2, unlabelled: 1, kept: 3 }));
    expect(score.findings.map((f) => f.outcome)).toEqual([
      'false_positive',
      'false_positive',
      'unlabelled',
    ]);
    expect(score.passed).toBe(false);
  });

  it('AC-072: a must_not_flag with no finding on its range passes with all counts zero', () => {
    const score = scoreTrial(mustNotFlag(10, 12), [], []);

    // Nothing flagged where it must not: pass, and neither FN nor TP is invented.
    expect(score.counts).toEqual(counts());
    expect(score.passed).toBe(true);
  });

  it('AC-072: a whole-diff must_not_flag makes any kept finding a false positive', () => {
    const kept = [finding({ file: 'any.ts', start_line: 3, end_line: 4 })];

    const score = scoreTrial(WHOLE, kept, []);

    expect(score.counts).toEqual(counts({ fp: 1, kept: 1 }));
    expect(score.passed).toBe(false);
    // And an empty answer passes.
    expect(scoreTrial(WHOLE, [], []).passed).toBe(true);
  });

  it('AC-075: dropped findings are listed as invalid_citation with their range and reason', () => {
    const dropped = [
      {
        finding: finding({ id: 'd1', file: 'ghost.ts', start_line: 7, end_line: 9, title: 'Ghost' }),
        reason: "file 'ghost.ts' not present in diff",
      },
    ];

    const score = scoreTrial(mustFind(10, 12), [finding({ start_line: 10, end_line: 10 })], dropped);

    // Counted as dropped only; the hit is still a TP.
    expect(score.counts).toEqual(counts({ tp: 1, kept: 1, dropped: 1 }));
    // The dropped finding keeps its location and carries the reason; kept findings carry none.
    expect(score.findings).toEqual([
      expect.objectContaining({ outcome: 'matched', drop_reason: null }),
      {
        file: 'ghost.ts',
        start_line: 7,
        end_line: 9,
        severity: 'WARNING',
        category: 'bug',
        title: 'Ghost',
        rationale: 'Because',
        outcome: 'invalid_citation',
        drop_reason: "file 'ghost.ts' not present in diff",
      },
    ]);
  });

  it('AC-071 / AC-075: a dropped finding on the expected place does not satisfy a must_find', () => {
    const dropped = [
      { finding: finding({ start_line: 10, end_line: 12 }), reason: 'lines 10-12 do not intersect any diff hunk' },
    ];

    const score = scoreTrial(mustFind(10, 12), [], dropped);

    // Only the findings that survived grounding can score: FN 1, dropped 1.
    expect(score.counts).toEqual(counts({ fn: 1, dropped: 1 }));
    expect(score.passed).toBe(false);
  });

  it('AC-075: a dropped finding on a must_not_flag range is not a false positive', () => {
    const dropped = [{ finding: finding({ start_line: 10, end_line: 12 }), reason: 'bad citation' }];

    const score = scoreTrial(mustNotFlag(10, 12), [], dropped);

    // The model never "flagged" it in a usable way: the trial passes.
    expect(score.counts).toEqual(counts({ dropped: 1 }));
    expect(score.passed).toBe(true);
  });
});

describe('sumCounts', () => {
  it('AC-076: adds every counter and returns zeros for an empty list', () => {
    expect(
      sumCounts([
        counts({ tp: 1, fp: 2, fn: 3, unlabelled: 4, kept: 5, dropped: 6 }),
        counts({ tp: 10, fp: 20, fn: 30, unlabelled: 40, kept: 50, dropped: 60 }),
      ]),
    ).toEqual({ tp: 11, fp: 22, fn: 33, unlabelled: 44, kept: 55, dropped: 66 });
    expect(sumCounts([])).toEqual(counts());
  });

  it('AC-076: does not mutate its inputs or leak state between calls', () => {
    const a = counts({ tp: 1 });

    sumCounts([a, counts({ tp: 1 })]);
    const again = sumCounts([a]);

    // A shared accumulator would make the second call return 3.
    expect(again.tp).toBe(1);
    expect(a.tp).toBe(1);
  });
});

describe('scoreCase', () => {
  it('AC-054: all trials passed makes the case passed with summed counts', () => {
    const result = scoreCase([trial({ tp: 1, kept: 1 }), trial({ tp: 1, kept: 2, unlabelled: 1 })]);

    expect(result.status).toBe('passed');
    expect(result.counts).toEqual(counts({ tp: 1 + 1, kept: 3, unlabelled: 1 }));
  });

  it('AC-054: one failed trial makes the case failed, and its counts are still pooled', () => {
    const result = scoreCase([trial({ tp: 1, kept: 1 }), trial({ fn: 1 }, false)]);

    expect(result.status).toBe('failed');
    expect(result.counts).toEqual(counts({ tp: 1, fn: 1, kept: 1 }));
  });

  it('AC-055 / EC-13: one errored trial (null) makes the case errored and it contributes nothing', () => {
    const result = scoreCase([trial({ tp: 1, kept: 4, dropped: 2 }), null, trial({ tp: 1, kept: 1 })]);

    // Even though two trials scored, a case without all trials is errored with zero counts.
    expect(result.status).toBe('errored');
    expect(result.counts).toEqual(counts());
  });

  it('AC-055: a case whose every trial errored is errored', () => {
    expect(scoreCase([null, null, null])).toEqual({ status: 'errored', counts: counts() });
  });
});

describe('poolMetrics', () => {
  it('AC-076: metrics are pooled over the counts, not an average of per-case ratios', () => {
    // Case A: recall 1/1 = 1, precision 1/1 = 1, citation 1/1 = 1.
    // Case B: recall 1/4 = 0.25, precision 1/4 = 0.25, citation 1/4 = 0.25.
    const a = counts({ tp: 1, kept: 1 });
    const b = counts({ tp: 1, fn: 3, fp: 3, kept: 1, dropped: 3 });

    const m = poolMetrics([a, b]);

    // Pooled: recall 2/5, precision 2/5, citation 2/5 = 0.4. An average of ratios would give 0.625.
    expect(m.recall).toBeCloseTo(0.4, 10);
    expect(m.precision).toBeCloseTo(0.4, 10);
    expect(m.citation_accuracy).toBeCloseTo(0.4, 10);
  });

  it('EC-10 / AC-076: nothing reported on a must_find gives recall 0, and precision and citation accuracy null', () => {
    const m = poolMetrics([counts({ fn: 1 })]);

    // recall = 0/1; precision has no findings to judge (0/0); no citation was made (0/0).
    expect(m).toEqual({ recall: 0, precision: null, citation_accuracy: null });
  });

  it('EC-11 / AC-076: a set with only must_not_flag cases has no recall', () => {
    const m = poolMetrics([counts({ fp: 1, kept: 1 }), counts()]);

    // tp + fn = 0, so recall has no value; precision is 0/1 = 0.
    expect(m.recall).toBeNull();
    expect(m.precision).toBe(0);
    expect(m.citation_accuracy).toBe(1);
  });

  it('AC-076: no counts at all gives null for every metric, never NaN', () => {
    expect(poolMetrics([])).toEqual({ recall: null, precision: null, citation_accuracy: null });
  });

  it('AC-076: unlabelled findings change neither recall nor precision', () => {
    const without = poolMetrics([counts({ tp: 1, fn: 1, fp: 1, kept: 2 })]);
    const withUnlabelled = poolMetrics([counts({ tp: 1, fn: 1, fp: 1, kept: 2, unlabelled: 50 })]);

    expect(withUnlabelled).toEqual(without);
    expect(without.recall).toBe(0.5);
    expect(without.precision).toBe(0.5);
  });
});

describe('runStatus', () => {
  it.each([
    [3, 0, 'completed', 'AC-054: every case scored'],
    [2, 1, 'partial', 'AC-056: some errored, at least one scored'],
    [0, 3, 'failed', 'AC-057: every case errored'],
    [0, 0, 'failed', 'AC-057: nothing scored at all'],
  ])('%i scored and %i errored is %s (%s)', (scored, errored, expected) => {
    expect(runStatus(scored, errored)).toBe(expected);
  });
});

describe('purity of the scorer (AC-074, NFR-04)', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../src/modules/evals/scorer.ts', import.meta.url)),
    'utf8',
  );
  const importLines = source.split('\n').filter((l) => /^import\b/.test(l.trim()));
  const specifiers = [...source.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);

  it('AC-074: the module imports nothing that could reach a model, the database or a service', () => {
    // Only the shared contracts and the module's own types; no LLM port, service, repository, db, adapter or reviewer-core.
    expect(specifiers.length).toBeGreaterThan(0);
    for (const spec of specifiers) {
      expect(['@devdigest/shared', './types.js']).toContain(spec);
    }
  });

  it('AC-074: every import is type-only, so nothing is loaded at runtime', () => {
    expect(importLines.length).toBeGreaterThan(0);
    for (const line of importLines) {
      expect(line).toMatch(/^import type\b/);
    }
  });
});
