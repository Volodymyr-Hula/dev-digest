import { describe, it, expect } from 'vitest';
import { matches } from '../src/modules/evals/scorer.js';
import { lineRange, sharesLine } from '../src/platform/finding-location.js';

/**
 * The location rule of SPEC multi-agent-review AC-061 / EC-08: two findings are at the same place
 * when they name the same file and their inclusive line ranges share at least one line.
 */

const at = (start_line: number, end_line: number, file = 'src/a.ts') => ({
  file,
  start_line,
  end_line,
});

/** `a` may come with swapped lines (model output); `b` is ordered, as a saved expectation is. */
const CASES = [
  { name: 'identical ranges', a: at(10, 12), b: at(10, 12), shares: true },
  { name: 'partial overlap', a: at(1, 5), b: at(4, 9), shares: true },
  { name: 'touching: a ends on the first line of b', a: at(1, 5), b: at(5, 9), shares: true },
  { name: 'touching: a starts on the last line of b', a: at(9, 12), b: at(5, 9), shares: true },
  { name: 'a single line inside b', a: at(7, 7), b: at(5, 9), shares: true },
  { name: 'a contains b', a: at(1, 20), b: at(5, 9), shares: true },
  { name: 'adjacent lines, a before b', a: at(1, 5), b: at(6, 9), shares: false },
  { name: 'adjacent lines, a after b', a: at(10, 12), b: at(5, 9), shares: false },
  { name: 'far apart', a: at(100, 120), b: at(5, 9), shares: false },
  { name: 'same lines in another file', a: at(5, 9, 'src/b.ts'), b: at(5, 9), shares: false },
  { name: 'swapped lines that overlap', a: at(9, 4), b: at(1, 5), shares: true },
  { name: 'swapped lines that only touch', a: at(5, 1), b: at(5, 9), shares: true },
  { name: 'swapped lines around the whole of b', a: at(20, 1), b: at(5, 9), shares: true },
  { name: 'swapped lines that stay disjoint', a: at(30, 20), b: at(5, 9), shares: false },
];

describe('lineRange', () => {
  it('returns the inclusive range sorted, whichever way round the lines come (EC-08)', () => {
    // An ordered span stays as it is.
    expect(lineRange({ start_line: 4, end_line: 9 })).toEqual({ lo: 4, hi: 9 });
    // Swapped start and end lines are the same range.
    expect(lineRange({ start_line: 9, end_line: 4 })).toEqual({ lo: 4, hi: 9 });
    // A one-line finding is a range of one line.
    expect(lineRange({ start_line: 7, end_line: 7 })).toEqual({ lo: 7, hi: 7 });
  });
});

describe('sharesLine', () => {
  it.each(CASES)('$name -> $shares (AC-061)', ({ a, b, shares }) => {
    // Same file plus at least one shared line, per AC-061 and EC-08.
    expect(sharesLine(a, b)).toBe(shares);
    // "Share a line" does not depend on which finding comes first.
    expect(sharesLine(b, a)).toBe(shares);
  });

  it('treats swapped lines on both sides as the same ranges (EC-08)', () => {
    // 9..4 is lines 4-9 and 5..1 is lines 1-5: they share lines 4 and 5.
    expect(sharesLine(at(9, 4), at(5, 1))).toBe(true);
    // 9..6 is lines 6-9, which shares nothing with lines 1-5.
    expect(sharesLine(at(9, 6), at(5, 1))).toBe(false);
  });
});

describe('parity with the evals scorer copy of the overlap rule', () => {
  // The scorer may not import runtime code (SPEC-04 AC-074), so it keeps its own copy of the rule.
  it.each(CASES)('$name: matches and sharesLine agree', ({ a, b, shares }) => {
    const scored = matches(a, { type: 'must_find', ...b });
    // The scorer follows the same "same file, at least one shared line" rule.
    expect(scored).toBe(shares);
    // Neither copy may drift from the other.
    expect(scored).toBe(sharesLine(a, b));
  });
});
