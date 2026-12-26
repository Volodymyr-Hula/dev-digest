/**
 * Pure location rules of findings, used by the multi-agent grouping. The evals scorer applies the
 * same rule in `matches`, but keeps its own copy: it may not import runtime code (SPEC-04 AC-074).
 */

export interface LineSpan {
  start_line: number;
  end_line: number;
}

export interface Location extends LineSpan {
  file: string;
}

/** Sorted, inclusive line range. Models sometimes swap the lines; the grounding gate sorts them too. */
export function lineRange({ start_line, end_line }: LineSpan): { lo: number; hi: number } {
  return { lo: Math.min(start_line, end_line), hi: Math.max(start_line, end_line) };
}

/** Same file and at least one shared line. */
export function sharesLine(a: Location, b: Location): boolean {
  if (a.file !== b.file) return false;
  const ra = lineRange(a);
  const rb = lineRange(b);
  return ra.lo <= rb.hi && ra.hi >= rb.lo;
}
