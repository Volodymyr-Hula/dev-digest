import type {
  EvalExpectation,
  EvalFinding,
  EvalFindingOutcome,
  EvalMetrics,
  Finding,
} from '@devdigest/shared';
import type { ScoreCounts } from './types.js';

/**
 * The scoring rule (SPEC-04, "Scoring rule"). Code only: it compares locations
 * of the findings that survived the grounding gate and never asks a model.
 */

const ZERO: ScoreCounts = { tp: 0, fp: 0, fn: 0, unlabelled: 0, kept: 0, dropped: 0 };

export interface TrialScore {
  counts: ScoreCounts;
  passed: boolean;
  findings: EvalFinding[];
}

/** Same file and at least one shared line; a whole-diff expectation matches everything. */
export function matches(
  finding: Pick<Finding, 'file' | 'start_line' | 'end_line'>,
  expectation: EvalExpectation,
): boolean {
  if ('whole_diff' in expectation) return true;
  if (finding.file !== expectation.file) return false;
  // Models sometimes swap the lines; the grounding gate sorts them too.
  const lo = Math.min(finding.start_line, finding.end_line);
  const hi = Math.max(finding.start_line, finding.end_line);
  return lo <= expectation.end_line && hi >= expectation.start_line;
}

function toEvalFinding(
  f: Finding,
  outcome: EvalFindingOutcome,
  dropReason: string | null = null,
): EvalFinding {
  return {
    file: f.file,
    start_line: f.start_line,
    end_line: f.end_line,
    severity: f.severity,
    category: f.category,
    title: f.title,
    rationale: f.rationale,
    outcome,
    drop_reason: dropReason,
  };
}

export function scoreTrial(
  expectation: EvalExpectation,
  kept: readonly Finding[],
  dropped: readonly { finding: Finding; reason: string }[],
): TrialScore {
  const mustFind = expectation.type === 'must_find';
  const hits = kept.filter((f) => matches(f, expectation));
  const counts: ScoreCounts = {
    // Several findings on one expected place are still one true positive.
    tp: mustFind && hits.length > 0 ? 1 : 0,
    fn: mustFind && hits.length === 0 ? 1 : 0,
    fp: mustFind ? 0 : hits.length,
    unlabelled: kept.length - hits.length,
    kept: kept.length,
    dropped: dropped.length,
  };
  return {
    counts,
    passed: mustFind ? counts.tp === 1 : counts.fp === 0,
    findings: [
      ...kept.map((f) =>
        toEvalFinding(
          f,
          hits.includes(f) ? (mustFind ? 'matched' : 'false_positive') : 'unlabelled',
        ),
      ),
      ...dropped.map((d) => toEvalFinding(d.finding, 'invalid_citation', d.reason)),
    ],
  };
}

export function sumCounts(items: readonly ScoreCounts[]): ScoreCounts {
  return items.reduce<ScoreCounts>(
    (sum, c) => ({
      tp: sum.tp + c.tp,
      fp: sum.fp + c.fp,
      fn: sum.fn + c.fn,
      unlabelled: sum.unlabelled + c.unlabelled,
      kept: sum.kept + c.kept,
      dropped: sum.dropped + c.dropped,
    }),
    ZERO,
  );
}

/**
 * A case from its trials (`null` = the trial errored). One errored trial makes
 * the case errored, and an errored case contributes nothing to the metrics.
 */
export function scoreCase(trials: readonly (TrialScore | null)[]): {
  status: 'passed' | 'failed' | 'errored';
  counts: ScoreCounts;
} {
  const scored = trials.filter((s): s is TrialScore => s !== null);
  if (scored.length === 0 || scored.length < trials.length) {
    return { status: 'errored', counts: ZERO };
  }
  return {
    status: scored.every((s) => s.passed) ? 'passed' : 'failed',
    counts: sumCounts(scored.map((s) => s.counts)),
  };
}

const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);

/** Metrics from pooled counts, never an average of ratios. A zero denominator has no value. */
export function poolMetrics(counts: readonly ScoreCounts[]): EvalMetrics {
  const c = sumCounts(counts);
  return {
    recall: ratio(c.tp, c.tp + c.fn),
    precision: ratio(c.tp, c.tp + c.fp),
    citation_accuracy: ratio(c.kept, c.kept + c.dropped),
  };
}

export function runStatus(
  scoredCases: number,
  erroredCases: number,
): 'completed' | 'partial' | 'failed' {
  if (scoredCases === 0) return 'failed';
  return erroredCases === 0 ? 'completed' : 'partial';
}
