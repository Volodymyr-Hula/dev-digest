import { describe, it, expect } from 'vitest';
import type { EvalRunRecord } from '@devdigest/shared';
import {
  caseToSummaryDto,
  dropAlerts,
  metricDeltas,
  resultToDto,
  runDeltas,
  runToDto,
  toTrend,
} from '../src/modules/evals/helpers.js';
import type {
  CaseSummaryRow,
  FullResultRow,
  LastResultRow,
  RunSummaryRow,
} from '../src/modules/evals/types.js';

/**
 * Pure helpers of the evals module (spec: specs/agent-evals.md AC-080, AC-120, AC-127, AC-128,
 * EC-15, EC-16). Fixed fixture timestamps only; nothing reads the clock.
 */

let seq = 0;
function run(over: Partial<EvalRunRecord> = {}): EvalRunRecord {
  seq += 1;
  return {
    id: `run-${seq}`,
    agent_id: 'agent-1',
    agent_name: 'Agent',
    status: 'completed',
    ran_at: `2026-01-${String(10 + seq).padStart(2, '0')}T10:00:00.000Z`,
    duration_ms: 1000,
    agent_version: 1,
    provider: 'openrouter',
    model: 'm1',
    dataset_version: 1,
    trials: 1,
    executions_done: 4,
    executions_total: 4,
    recall: 0.8,
    precision: 0.8,
    citation_accuracy: 0.8,
    invalid_citations: 0,
    unlabelled: 0,
    cases_passed: 4,
    cases_scored: 4,
    cases_errored: 0,
    cases_total: 4,
    cost_usd: 0.1,
    skills_changed: false,
    error: null,
    ...over,
  };
}
const withMetric = (recall: number | null, precision: number | null, citation: number | null, over: Partial<EvalRunRecord> = {}) =>
  run({ recall, precision, citation_accuracy: citation, ...over });

describe('metricDeltas', () => {
  it('AC-128: is current minus previous in percentage points', () => {
    const d = metricDeltas(
      { recall: 0.9, precision: 0.5, citation_accuracy: 1 },
      { recall: 0.8, precision: 0.75, citation_accuracy: 1 },
    );

    // +10 pt, -25 pt, unchanged.
    expect(d.recall).toBeCloseTo(10, 9);
    expect(d.precision).toBeCloseTo(-25, 9);
    expect(d.citation_accuracy).toBe(0);
  });

  it('AC-128: a metric without a value on either side has no delta (null, not 0)', () => {
    const d = metricDeltas(
      { recall: null, precision: 0.5, citation_accuracy: 0.5 },
      { recall: 0.5, precision: null, citation_accuracy: 0.5 },
    );

    expect(d.recall).toBeNull();
    expect(d.precision).toBeNull();
    expect(d.citation_accuracy).toBe(0);
  });

  it('AC-127: a drop of exactly one point is exactly 1, without floating-point noise', () => {
    // 0.91 − 0.90 in floating point is 0.010000000000000009; the delta must be a clean 1 pt.
    expect(metricDeltas({ recall: 0.9, precision: null, citation_accuracy: null }, { recall: 0.91, precision: null, citation_accuracy: null }).recall).toBe(-1);
  });
});

describe('runDeltas', () => {
  it('AC-128: a completed run gets deltas against the previous completed run of the same dataset version', () => {
    const previous = withMetric(0.5, 0.5, 1, { dataset_version: 3 });
    const latest = withMetric(0.75, 0.5, 1, { dataset_version: 3 });

    const d = runDeltas(latest, previous);

    expect(d?.recall).toBeCloseTo(25, 9);
    expect(d?.precision).toBe(0);
  });

  it('AC-128: there is no delta across dataset versions', () => {
    // Different case sets: the numbers are not comparable (D-22).
    expect(runDeltas(withMetric(0.9, 0.9, 0.9, { dataset_version: 2 }), withMetric(0.5, 0.5, 0.5, { dataset_version: 1 }))).toBeNull();
  });

  it('AC-128 / EC-16: a partial latest run gets no delta, a partial previous run is no baseline', () => {
    const completed = withMetric(0.5, 0.5, 0.5);

    // A partial run covers fewer cases than the baseline.
    expect(runDeltas(withMetric(0.9, 0.9, 0.9, { status: 'partial' }), completed)).toBeNull();
    // And a partial run cannot serve as the reference either.
    expect(runDeltas(withMetric(0.9, 0.9, 0.9), withMetric(0.5, 0.5, 0.5, { status: 'partial' }))).toBeNull();
  });

  it('AC-128: no previous run, or no latest run, means no delta', () => {
    expect(runDeltas(run(), null)).toBeNull();
    expect(runDeltas(null, run())).toBeNull();
  });
});

describe('dropAlerts', () => {
  const dropOf = (fromRecall: number, toRecall: number) =>
    dropAlerts(
      withMetric(toRecall, null, null, { agent_version: 7 }),
      withMetric(fromRecall, null, null),
    );

  it('AC-127: a drop of exactly 1 point (0.91 → 0.90) raises an alert naming metric, drop and prompt version', () => {
    const alerts = dropOf(0.91, 0.9);

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ metric: 'recall', agent_version: 7 });
    expect(alerts[0]!.drop).toBeCloseTo(1, 9);
  });

  it('AC-127: a drop of 0.9 points raises nothing', () => {
    // 0.90 → 0.891 is 0.9 pt: below the 1 pt threshold.
    expect(dropOf(0.9, 0.891)).toEqual([]);
  });

  it('AC-127: a bigger drop reports its size in points', () => {
    const [alert] = dropOf(0.9, 0.7);

    expect(alert!.drop).toBeCloseTo(20, 9);
  });

  it('AC-127: a rise or no change raises nothing', () => {
    expect(dropOf(0.5, 0.9)).toEqual([]);
    expect(dropOf(0.5, 0.5)).toEqual([]);
  });

  it('AC-127: every metric that fell is listed, in recall, precision, citation order', () => {
    const alerts = dropAlerts(withMetric(0.5, 0.5, 0.5), withMetric(0.9, 0.9, 0.5));

    expect(alerts.map((a) => a.metric)).toEqual(['recall', 'precision']);
  });

  it('AC-127: a metric without a value on either side is never an alert', () => {
    expect(dropAlerts(withMetric(null, 0.9, 0.9), withMetric(0.9, 0.9, 0.9))).toEqual([]);
    expect(dropAlerts(withMetric(0.1, 0.9, 0.9), withMetric(null, 0.9, 0.9))).toEqual([]);
  });

  it('AC-127 / AC-128: no alert across dataset versions, against a partial run, or without a previous run', () => {
    const latest = withMetric(0.1, 0.1, 0.1, { dataset_version: 2 });

    expect(dropAlerts(latest, withMetric(0.9, 0.9, 0.9, { dataset_version: 1 }))).toEqual([]);
    expect(dropAlerts(withMetric(0.1, 0.1, 0.1), withMetric(0.9, 0.9, 0.9, { status: 'partial' }))).toEqual([]);
    expect(dropAlerts(latest, null)).toEqual([]);
    expect(dropAlerts(null, run())).toEqual([]);
  });
});

describe('toTrend', () => {
  it('AC-120: lists completed and partial runs oldest first, from a newest-first input', () => {
    const newest = run({ id: 'r3', status: 'completed' });
    const middle = run({ id: 'r2', status: 'partial' });
    const oldest = run({ id: 'r1', status: 'completed' });

    const trend = toTrend([newest, middle, oldest]);

    // Chronological: oldest on the left of the chart.
    expect(trend.map((p) => p.run_id)).toEqual(['r1', 'r2', 'r3']);
    expect(trend.map((p) => p.status)).toEqual(['completed', 'partial', 'completed']);
  });

  it('AC-120: runs without metrics (running, failed, cancelled) are left out', () => {
    const trend = toTrend([
      run({ id: 'a', status: 'running' }),
      run({ id: 'b', status: 'failed', recall: null, precision: null, citation_accuracy: null }),
      run({ id: 'c', status: 'cancelled' }),
      run({ id: 'd', status: 'completed' }),
    ]);

    expect(trend.map((p) => p.run_id)).toEqual(['d']);
  });

  it('AC-120 / AC-122 / AC-123: a point carries the metrics, model, versions, cost and trials the chart needs', () => {
    const [point] = toTrend([
      run({
        id: 'x',
        ran_at: '2026-02-01T00:00:00.000Z',
        recall: 0.25,
        precision: null,
        citation_accuracy: 1,
        model: 'm9',
        agent_version: 4,
        dataset_version: 6,
        cost_usd: null,
        trials: 3,
      }),
    ]);

    expect(point).toEqual({
      run_id: 'x',
      ran_at: '2026-02-01T00:00:00.000Z',
      status: 'completed',
      recall: 0.25,
      precision: null,
      citation_accuracy: 1,
      model: 'm9',
      agent_version: 4,
      dataset_version: 6,
      cost_usd: null,
      trials: 3,
    });
  });

  it('AC-120: does not reorder the caller\'s array and handles an empty list', () => {
    const input = [run({ id: 'n' }), run({ id: 'o' })];

    toTrend(input);

    expect(input.map((r) => r.id)).toEqual(['n', 'o']);
    expect(toTrend([])).toEqual([]);
  });
});

describe('row to DTO conversion', () => {
  const summaryRow = (over: Partial<RunSummaryRow> = {}): RunSummaryRow => ({
    id: 'run-1',
    agentId: 'agent-1',
    agentName: 'Agent',
    kind: 'set',
    status: 'completed',
    ranAt: new Date('2026-01-15T12:00:00Z'),
    agentVersion: 2,
    provider: 'openrouter',
    model: 'm1',
    skillsChanged: false,
    datasetVersion: 5,
    trials: 2,
    executionsDone: 8,
    executionsTotal: 8,
    invalidCitations: 1,
    unlabelled: 2,
    casesPassed: 3,
    casesScored: 4,
    casesErrored: 0,
    casesTotal: 4,
    recall: 0.5,
    precision: null,
    citationAccuracy: 0.9,
    durationMs: 1234,
    costUsd: null,
    error: null,
    ...over,
  });

  it('AC-092: runToDto keeps an unknown cost and missing metrics as null and formats the date as ISO', () => {
    const dto = runToDto(summaryRow());

    expect(dto.ran_at).toBe('2026-01-15T12:00:00.000Z');
    expect(dto.cost_usd).toBeNull();
    expect(dto.precision).toBeNull();
    expect(dto.citation_accuracy).toBe(0.9);
    expect(dto.dataset_version).toBe(5);
    expect(dto.cases_passed).toBe(3);
  });

  const lastResult = (over: Partial<LastResultRow> = {}): LastResultRow => ({
    runId: 'run-1',
    caseId: 'case-1',
    caseName: 'Case',
    contentHash: 'h-old',
    status: 'passed',
    tp: 1,
    fp: 0,
    fn: 0,
    unlabelled: 0,
    kept: 1,
    dropped: 0,
    error: null,
    durationMs: 5,
    costUsd: null,
    finishedAt: new Date('2026-01-15T12:00:00Z'),
    kind: 'single',
    ...over,
  });
  const caseRow = (contentHash: string): CaseSummaryRow =>
    ({
      id: 'case-1',
      ownerKind: 'agent',
      ownerId: 'agent-1',
      name: 'Case',
      status: 'active',
      expectedOutput: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1 },
      sourceFindingId: null,
      contentHash,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-02T00:00:00Z'),
    }) as unknown as CaseSummaryRow;

  it('AC-080: the last result of an edited case is stale; of an unchanged case it is not', () => {
    const edited = caseToSummaryDto(caseRow('h-new'), lastResult());
    const same = caseToSummaryDto(caseRow('h-old'), lastResult());

    // The result was computed from content "h-old"; the case now has "h-new".
    expect(edited.last_result?.stale).toBe(true);
    expect(same.last_result?.stale).toBe(false);
    expect(same.last_result).toMatchObject({ run_id: 'run-1', kind: 'single', status: 'passed' });
  });

  it('AC-080: a case that was never run has no last result', () => {
    expect(caseToSummaryDto(caseRow('h'), undefined).last_result).toBeNull();
  });

  it('AC-080: the result of a deleted case (no current hash) is not stale and is shown from its own snapshot', () => {
    const full: FullResultRow = {
      kind: 'set',
      snapshot: {
        id: 'case-1',
        name: 'Case',
        content_hash: 'h-old',
        input_diff: 'the diff as it was run',
        input_meta: { title: 'T', body: null },
        expected_output: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1 },
      },
      result: (({ kind: _kind, ...rest }) => rest)(lastResult({ kind: 'set' })) as FullResultRow['result'],
    } as FullResultRow;

    const dto = resultToDto(full, null);

    expect(dto.stale).toBe(false);
    // Content comes from the run's snapshot, not from the (maybe edited) case.
    expect(dto.input_diff).toBe('the diff as it was run');
    expect(dto.case_name).toBe('Case');
  });
});
