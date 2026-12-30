import { describe, it, expect } from 'vitest';
import { AgentColumn, Conflict, type Severity } from '@devdigest/shared';
import type { FindingRow } from '../src/db/rows.js';
import {
  groupFindings,
  isConflict,
  toColumn,
  totalCost,
  totalDuration,
  verdictFor,
} from '../src/modules/multi-agent/helpers.js';

/** Pure rules of the multi-agent view: SPEC multi-agent-review AC-046, AC-061…AC-067, EC-07…EC-09. */

type Status = AgentColumn['status'];
type ColumnFinding = AgentColumn['findings'][number];

const finding = (id: string, over: Partial<ColumnFinding> = {}): ColumnFinding => ({
  id,
  review_id: `review-of-${id}`,
  severity: 'WARNING',
  category: 'bug',
  title: `Title of ${id}`,
  file: 'src/a.ts',
  start_line: 1,
  end_line: 1,
  rationale: `Rationale of ${id}`,
  suggestion: null,
  confidence: 0.8,
  kind: 'finding',
  accepted_at: null,
  dismissed_at: null,
  ...over,
});

const lines = (id: string, start_line: number, end_line: number, over: Partial<ColumnFinding> = {}) =>
  finding(id, { start_line, end_line, ...over });

const column = (
  name: string,
  findings: ColumnFinding[] = [],
  status: Status = 'done',
): AgentColumn => ({
  run_id: `run-${name}`,
  agent_id: `agent-${name}`,
  agent_name: name,
  provider: 'openai',
  model: 'gpt-4.1',
  status,
  error: null,
  verdict: null,
  score: null,
  summary: null,
  duration_ms: null,
  cost_usd: null,
  findings,
});

/** The groups as `file start-end [sorted ids]`, the part of a group that AC-061 decides. */
const shape = (groups: Conflict[]) =>
  groups.map((g) => ({
    file: g.file,
    start: g.start_line,
    end: g.end_line,
    ids: g.takes.flatMap((take) => take.finding_ids).sort(),
  }));

describe('groupFindings: which findings belong together (AC-061, EC-07, EC-08)', () => {
  const a = lines('a', 1, 5);
  const b = lines('b', 4, 9);
  const c = lines('c', 8, 12);

  it('links A(1-5) and C(8-12) into one group of lines 1-12 through B(4-9) (EC-07)', () => {
    const groups = groupFindings([column('A', [a]), column('B', [b]), column('C', [c])]);

    // A and C share no line, but both share one with B: one group spanning all three.
    expect(shape(groups)).toEqual([{ file: 'src/a.ts', start: 1, end: 12, ids: ['a', 'b', 'c'] }]);
    // The answer satisfies the published Conflict contract.
    expect(Conflict.array().safeParse(groups).success).toBe(true);
  });

  it.each([
    { order: 'C, B, A', columns: () => [column('C', [c]), column('B', [b]), column('A', [a])] },
    { order: 'A, C, B', columns: () => [column('A', [a]), column('C', [c]), column('B', [b])] },
    { order: 'one agent, C then A then B', columns: () => [column('A', [c, a, b])] },
  ])('gives the same group when the input order is $order', ({ columns }) => {
    // Grouping is a property of the findings, not of the order they arrive in.
    expect(shape(groupFindings(columns()))).toEqual([
      { file: 'src/a.ts', start: 1, end: 12, ids: ['a', 'b', 'c'] },
    ]);
  });

  it('keeps one group when a wide range holds two ranges that share no line with each other', () => {
    const groups = groupFindings([
      column('A', [lines('wide', 1, 20)]),
      column('B', [lines('early', 2, 3), lines('late', 10, 12)]),
    ]);

    // "late" is linked through "wide", even though it starts after "early" ends.
    expect(shape(groups)).toEqual([
      { file: 'src/a.ts', start: 1, end: 20, ids: ['early', 'late', 'wide'] },
    ]);
  });

  it('joins ranges that touch on one line and separates lines 5 and 6', () => {
    const touching = groupFindings([column('A', [lines('a', 1, 5)]), column('B', [lines('b', 5, 9)])]);
    const apart = groupFindings([column('A', [lines('a', 5, 5)]), column('B', [lines('b', 6, 6)])]);

    // Line 5 is shared: one group.
    expect(shape(touching)).toEqual([{ file: 'src/a.ts', start: 1, end: 9, ids: ['a', 'b'] }]);
    // Neighbouring lines share nothing: two groups, ordered by start line.
    expect(shape(apart)).toEqual([
      { file: 'src/a.ts', start: 5, end: 5, ids: ['a'] },
      { file: 'src/a.ts', start: 6, end: 6, ids: ['b'] },
    ]);
  });

  it('never groups findings of different files, and puts every id in exactly one group', () => {
    const columns = [
      column('A', [
        lines('a1', 1, 10, { file: 'src/b.ts' }),
        lines('a2', 1, 10),
        lines('a3', 40, 41),
      ]),
      column('B', [lines('b1', 5, 6, { file: 'src/b.ts' }), lines('b2', 5, 6)]),
      column('C', [], 'done'),
    ];

    const groups = groupFindings(columns);

    // Same lines in two files stay two groups; groups are ordered by file, then start line.
    expect(shape(groups)).toEqual([
      { file: 'src/a.ts', start: 1, end: 10, ids: ['a2', 'b2'] },
      { file: 'src/a.ts', start: 40, end: 41, ids: ['a3'] },
      { file: 'src/b.ts', start: 1, end: 10, ids: ['a1', 'b1'] },
    ]);
    // Nothing is lost and nothing is counted twice (AC-062).
    expect(groups.flatMap((g) => g.takes.flatMap((t) => t.finding_ids)).sort()).toEqual([
      'a1',
      'a2',
      'a3',
      'b1',
      'b2',
    ]);
  });

  it('reads swapped start and end lines as the same range (EC-08)', () => {
    const groups = groupFindings([
      column('A', [lines('swapped', 5, 1)]),
      column('B', [lines('b', 4, 9)]),
      column('C', [lines('far', 30, 20)]),
    ]);

    // 5..1 is lines 1-5 and joins 4-9; 30..20 is its own group, reported low to high.
    expect(shape(groups)).toEqual([
      { file: 'src/a.ts', start: 1, end: 9, ids: ['b', 'swapped'] },
      { file: 'src/a.ts', start: 20, end: 30, ids: ['far'] },
    ]);
  });

  it('has no group when no agent reported a finding', () => {
    // No finding, no location group.
    expect(groupFindings([column('A'), column('B')])).toEqual([]);
  });
});

describe('groupFindings: what each group says per agent (AC-062…AC-067)', () => {
  it('carries one take per agent, in column order, pointing at that agent’s own findings', () => {
    const [group, ...rest] = groupFindings([
      column('Architecture', [], 'done'),
      column('Performance', [lines('p1', 3, 4)]),
      column('Security', [lines('s1', 1, 3), lines('s2', 4, 6)]),
      column('Style', [], 'failed'),
    ]);

    // All three findings are one place.
    expect(rest).toEqual([]);
    // One verdict per agent of the run, also for those without a finding (AC-063, AC-065, AC-066).
    expect(group!.takes).toEqual([
      {
        run_id: 'run-Architecture',
        agent_id: 'agent-Architecture',
        persona: 'Architecture',
        verdict: 'ignored',
        finding_ids: [],
      },
      {
        run_id: 'run-Performance',
        agent_id: 'agent-Performance',
        persona: 'Performance',
        verdict: 'WARNING',
        finding_ids: ['p1'],
      },
      {
        run_id: 'run-Security',
        agent_id: 'agent-Security',
        persona: 'Security',
        verdict: 'WARNING',
        finding_ids: expect.arrayContaining(['s1', 's2']),
      },
      {
        run_id: 'run-Style',
        agent_id: 'agent-Style',
        persona: 'Style',
        verdict: 'no_result',
        finding_ids: [],
      },
    ]);
    // An agent with two findings here points at exactly those two.
    expect(group!.takes[2]!.finding_ids).toHaveLength(2);
  });

  it('gives an agent with several findings in one group its highest severity (AC-064)', () => {
    const [group] = groupFindings([
      column('A', [
        lines('s', 1, 3, { severity: 'SUGGESTION' }),
        lines('c', 2, 4, { severity: 'CRITICAL' }),
        lines('w', 3, 5, { severity: 'WARNING' }),
      ]),
      column('B', [lines('b', 1, 5, { severity: 'CRITICAL' })]),
    ]);

    // CRITICAL outranks WARNING and SUGGESTION, wherever it stands in the list.
    expect(group!.takes.map((t) => t.verdict)).toEqual(['CRITICAL', 'CRITICAL']);
    // Both agents' highest severity is the same, so they do not disagree (AC-067).
    expect(group!.is_conflict).toBe(false);
  });

  it('marks only the groups where the finished agents disagree (AC-067)', () => {
    const groups = groupFindings([
      column('A', [
        lines('agree-a', 1, 1),
        lines('severity-a', 10, 10, { severity: 'CRITICAL' }),
        lines('missed-a', 20, 20),
      ]),
      column('B', [lines('agree-b', 1, 1), lines('severity-b', 10, 10, { severity: 'SUGGESTION' })]),
      column('C', [], 'failed'),
    ]);

    // Same severity; two severities; flagged by A and not by B. The failed agent counts for nothing.
    expect(groups.map((g) => [g.start_line, g.is_conflict])).toEqual([
      [1, false],
      [10, true],
      [20, true],
    ]);
  });

  it('takes the title from the highest-severity finding, not from the first one', () => {
    const [group] = groupFindings([
      column('A', [lines('low', 1, 9, { severity: 'SUGGESTION', title: 'Rename this' })]),
      column('B', [lines('top', 5, 6, { severity: 'CRITICAL', title: 'SQL injection' })]),
      column('C', [lines('mid', 2, 3, { severity: 'WARNING', title: 'Slow loop' })]),
    ]);

    // MC-04: the group title is the highest-severity finding's title.
    expect(group!.title).toBe('SQL injection');
  });

  it('breaks a severity tie for the title by the lowest start line', () => {
    const [group] = groupFindings([
      column('A', [lines('later', 4, 8, { title: 'Later' })]),
      column('B', [lines('earlier', 2, 5, { title: 'Earlier' })]),
    ]);

    // Plan: equal severity -> the finding that starts first names the group.
    expect(group!.title).toBe('Earlier');
  });
});

describe('verdictFor (AC-064…AC-066)', () => {
  const of = (...severities: Severity[]) => severities.map((severity) => ({ severity }));

  it.each([
    { severities: of('SUGGESTION'), verdict: 'SUGGESTION' },
    { severities: of('SUGGESTION', 'WARNING'), verdict: 'WARNING' },
    { severities: of('WARNING', 'SUGGESTION'), verdict: 'WARNING' },
    { severities: of('WARNING', 'CRITICAL', 'SUGGESTION'), verdict: 'CRITICAL' },
  ])('a done agent gets the highest of $severities.length severities: $verdict', (row) => {
    // The verdict is the highest severity among the agent's findings, in any order.
    expect(verdictFor('done', row.severities)).toBe(row.verdict);
  });

  it('reads "ignored" for a done agent without a finding in the group', () => {
    // AC-065: done and nothing here means "did not flag".
    expect(verdictFor('done', [])).toBe('ignored');
  });

  it.each(['queued', 'running', 'failed', 'cancelled'] as const)(
    'reads "no_result" for a %s agent, never "ignored"',
    (status) => {
      // AC-066: an agent that did not finish has no stance.
      expect(verdictFor(status, [])).toBe('no_result');
      // Even findings handed in for it do not give it a stance.
      expect(verdictFor(status, of('CRITICAL'))).toBe('no_result');
    },
  );
});

describe('isConflict truth table (AC-067)', () => {
  it.each([
    { verdicts: ['WARNING', 'ignored'], conflict: true, why: 'one done agent did not flag it' },
    { verdicts: ['CRITICAL', 'WARNING'], conflict: true, why: 'two severities' },
    { verdicts: ['WARNING', 'WARNING', 'SUGGESTION'], conflict: true, why: 'one severity differs' },
    { verdicts: ['CRITICAL', 'ignored', 'no_result'], conflict: true, why: 'a miss beside a failure' },
    { verdicts: ['WARNING', 'WARNING', 'WARNING'], conflict: false, why: 'all agree' },
    { verdicts: ['WARNING', 'no_result'], conflict: false, why: 'the other agent did not finish' },
    { verdicts: ['CRITICAL', 'no_result', 'CRITICAL'], conflict: false, why: 'the done ones agree' },
    { verdicts: ['CRITICAL'], conflict: false, why: 'only one agent' },
    { verdicts: ['no_result', 'no_result'], conflict: false, why: 'nobody finished' },
  ] as const)('$verdicts -> $conflict ($why)', ({ verdicts, conflict }) => {
    // Only the agents that are done can disagree.
    expect(isConflict(verdicts)).toBe(conflict);
  });
});

const findingRow = (over: Partial<FindingRow> = {}): FindingRow => ({
  id: 'f1',
  reviewId: 'rev1',
  file: 'src/a.ts',
  startLine: 3,
  endLine: 4,
  severity: 'CRITICAL',
  category: 'security',
  title: 'Secret in code',
  rationale: 'Line 3 holds a **literal** key.\n\nRotate it.',
  suggestion: 'Read it from the environment.',
  confidence: 0.91,
  kind: 'finding',
  trifectaComponents: null,
  acceptedAt: null,
  dismissedAt: new Date('2026-12-01T10:00:00.000Z'),
  ...over,
});

const record = (status: Status, costUsd: number | null = 0.02) => ({
  run: {
    id: 'run1',
    workspaceId: 'ws1',
    agentId: 'agent1',
    prId: 'pr1',
    ranAt: new Date('2026-12-01T09:00:00.000Z'),
    provider: 'openai',
    model: 'gpt-4.1',
    durationMs: status === 'done' ? 4200 : null,
    tokensIn: null,
    tokensOut: null,
    costUsd,
    status,
    error: null,
    source: 'local' as const,
    findingsCount: null,
    grounding: null,
    score: null,
    blockers: null,
    kind: 'review' as const,
    attempts: null,
    multiAgentRunId: 'multi1',
    agentName: 'Security',
    finishedAt: null,
  },
  currentAgentName: 'Security',
});

const review = (findings: FindingRow[]) => ({
  runId: 'run1',
  verdict: 'request_changes',
  summary: 'One blocker.',
  score: 61,
  findings,
});

describe('toColumn: the findings a group points at (AC-062, AC-066, EC-09)', () => {
  it('keeps severity, title and rationale of every original finding unchanged', () => {
    const rows = [
      findingRow(),
      findingRow({ id: 'f2', severity: 'SUGGESTION', title: 'Name it', rationale: 'Unclear name.' }),
    ];

    const col = toColumn(record('done'), review(rows));
    const [group] = groupFindings([col]);

    // Each original keeps its own severity, title and rationale, also a dismissed one.
    expect(col.findings).toEqual([
      expect.objectContaining({
        id: 'f1',
        severity: 'CRITICAL',
        title: 'Secret in code',
        rationale: 'Line 3 holds a **literal** key.\n\nRotate it.',
      }),
      expect.objectContaining({
        id: 'f2',
        severity: 'SUGGESTION',
        title: 'Name it',
        rationale: 'Unclear name.',
      }),
    ]);
    // The group references both originals by id, merging neither away.
    expect([...group!.takes[0]!.finding_ids].sort()).toEqual(['f1', 'f2']);
    // The agent is named with its group verdict.
    expect(group!.takes[0]).toMatchObject({ persona: 'Security', verdict: 'CRITICAL' });
    // The column satisfies the published contract.
    expect(AgentColumn.safeParse(col).success).toBe(true);
  });

  it.each(['queued', 'running', 'failed', 'cancelled'] as const)(
    'shows no findings or score of a %s run, even when a review row already exists',
    (status) => {
      const col = toColumn(record(status), review([findingRow()]));

      // Only a done run has a result; a stored review must not show beside "running" or "failed".
      expect(col).toMatchObject({ status, findings: [], score: null, summary: null, verdict: null });
      // So it contributes no group of its own.
      expect(groupFindings([col])).toEqual([]);
    },
  );

  it('keeps an unpriced run’s cost null instead of zero (EC-09)', () => {
    // An unknown price is shown as "—", which needs null on the wire.
    expect(toColumn(record('done', null), review([])).cost_usd).toBeNull();
  });
});

describe('totalCost (AC-046, EC-09)', () => {
  it.each([
    { costs: [0.25, 0.5], total: 0.75, why: 'all known' },
    { costs: [0.25, null, 0.5], total: 0.75, why: 'an unpriced agent is left out' },
    { costs: [null, 0], total: 0, why: 'a known zero is a cost' },
    { costs: [null, null], total: null, why: 'nothing is known' },
    { costs: [], total: null, why: 'no runs' },
  ])('$costs -> $total ($why)', ({ costs, total }) => {
    // The header shows the sum of the known costs only.
    expect(totalCost(costs)).toBe(total);
  });
});

describe('totalDuration (AC-046)', () => {
  const ranAt = new Date('2026-12-01T09:00:00.000Z');
  const now = Date.parse('2026-12-01T09:01:00.000Z');
  const run = (status: Status, finishedAfterMs: number | null) => ({
    status,
    finishedAt: finishedAfterMs === null ? null : new Date(ranAt.getTime() + finishedAfterMs),
  });

  it('is the wall clock up to the latest finish, not the sum of the agents', () => {
    const runs = [run('done', 8_200), run('failed', 3_000), run('cancelled', 1_000)];

    // All finished: from the start of the run to the last agent's end, whatever "now" is.
    expect(totalDuration(ranAt, runs, now)).toBe(8_200);
  });

  it.each(['queued', 'running'] as const)('runs up to now while an agent run is %s', (status) => {
    // An active run is still going, even though another agent already finished.
    expect(totalDuration(ranAt, [run('done', 8_200), run(status, null)], now)).toBe(60_000);
    // The same holds before any agent finished.
    expect(totalDuration(ranAt, [run(status, null)], now)).toBe(60_000);
  });

  it('uses the recorded finishes when one run of an ended run never got one', () => {
    // A reaped run has no finish time; the others still bound the wall clock.
    expect(totalDuration(ranAt, [run('failed', null), run('done', 5_000)], now)).toBe(5_000);
  });

  it('is unknown (null) when nothing is active and nothing recorded a finish', () => {
    // All reaped after a restart: there is no real end to measure to.
    expect(totalDuration(ranAt, [run('failed', null), run('failed', null)], now)).toBeNull();
    // Every agent run was deleted from the history (EC-06): nothing to measure.
    expect(totalDuration(ranAt, [], now)).toBeNull();
  });

  it('is never negative when the two clocks disagree', () => {
    // `ran_at` and `finished_at` come from different clocks; a duration cannot be below zero.
    expect(totalDuration(ranAt, [run('done', -50)], now)).toBe(0);
  });
});
