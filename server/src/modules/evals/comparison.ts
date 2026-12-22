import type {
  EvalCaseRef,
  EvalConfigChange,
  EvalMetrics,
  EvalRunConfig,
} from '@devdigest/shared';
import { metricDeltas } from './helpers.js';
import { poolMetrics } from './scorer.js';
import type { ResultSummaryRow } from './types.js';

export interface RunComparison {
  common_cases: number;
  base_metrics: EvalMetrics | null;
  target_metrics: EvalMetrics | null;
  deltas_pp: EvalMetrics | null;
  regressed: EvalCaseRef[];
  fixed: EvalCaseRef[];
}

/**
 * Pair the results that have the same content and are scored in both runs.
 * Cases with equal content are a multiset: the same case id pairs first, the
 * rest in order.
 */
function pairCommonCases(
  base: readonly ResultSummaryRow[],
  target: readonly ResultSummaryRow[],
): [ResultSummaryRow, ResultSummaryRow][] {
  const free = new Map<string, ResultSummaryRow[]>();
  for (const row of target) {
    if (row.status === 'errored') continue;
    free.set(row.contentHash, [...(free.get(row.contentHash) ?? []), row]);
  }
  const take = (b: ResultSummaryRow, sameId: boolean): ResultSummaryRow | undefined => {
    const candidates = free.get(b.contentHash) ?? [];
    const i = sameId ? candidates.findIndex((c) => c.caseId === b.caseId) : 0;
    return i < 0 ? undefined : candidates.splice(i, 1)[0];
  };

  const scored = base.filter((b) => b.status !== 'errored');
  const pairs: [ResultSummaryRow, ResultSummaryRow][] = [];
  const unpaired: ResultSummaryRow[] = [];
  for (const b of scored) {
    const t = take(b, true);
    if (t) pairs.push([b, t]);
    else unpaired.push(b);
  }
  for (const b of unpaired) {
    const t = take(b, false);
    if (t) pairs.push([b, t]);
  }
  return pairs;
}

/** Metrics, deltas and changed outcomes over the common cases only. */
export function compareResults(
  base: readonly ResultSummaryRow[],
  target: readonly ResultSummaryRow[],
): RunComparison {
  const pairs = pairCommonCases(base, target);
  if (pairs.length === 0) {
    return {
      common_cases: 0,
      base_metrics: null,
      target_metrics: null,
      deltas_pp: null,
      regressed: [],
      fixed: [],
    };
  }
  const baseMetrics = poolMetrics(pairs.map(([b]) => b));
  const targetMetrics = poolMetrics(pairs.map(([, t]) => t));
  const changed = (from: string, to: string): EvalCaseRef[] =>
    pairs
      .filter(([b, t]) => b.status === from && t.status === to)
      .map(([, t]) => ({ case_id: t.caseId, name: t.caseName }));
  return {
    common_cases: pairs.length,
    base_metrics: baseMetrics,
    target_metrics: targetMetrics,
    deltas_pp: metricDeltas(targetMetrics, baseMetrics),
    regressed: changed('passed', 'failed'),
    fixed: changed('failed', 'passed'),
  };
}

/** What differs between two captured configurations, besides the system prompt. */
export function diffConfig(base: EvalRunConfig, target: EvalRunConfig): EvalConfigChange[] {
  const changes: EvalConfigChange[] = [];
  for (const kind of ['provider', 'model', 'strategy'] as const) {
    if (base[kind] !== target[kind]) changes.push({ kind, from: base[kind], to: target[kind] });
  }

  const baseById = new Map(base.skills.map((s) => [s.id, s]));
  const targetById = new Map(target.skills.map((s) => [s.id, s]));
  for (const s of target.skills) {
    if (!baseById.has(s.id)) changes.push({ kind: 'skill_added', name: s.name, version: s.version });
  }
  for (const s of base.skills) {
    if (!targetById.has(s.id)) {
      changes.push({ kind: 'skill_removed', name: s.name, version: s.version });
    }
  }
  for (const s of target.skills) {
    const before = baseById.get(s.id);
    if (before && before.version !== s.version) {
      changes.push({ kind: 'skill_version', name: s.name, from: before.version, to: s.version });
    }
  }
  const order = (skills: EvalRunConfig['skills'], other: ReadonlyMap<string, unknown>) =>
    skills.filter((s) => other.has(s.id)).map((s) => s.id).join('\n');
  if (order(base.skills, targetById) !== order(target.skills, baseById)) {
    changes.push({ kind: 'skills_reordered' });
  }
  return changes;
}
