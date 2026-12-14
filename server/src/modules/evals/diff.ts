import type { EvalExpectation, UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import { MAX_CASE_DIFF_BYTES } from './constants.js';

/**
 * Case diffs: pasted by hand or copied from a PR. `parseUnifiedDiff` never
 * rejects input and is used by real reviews, so everything it does not handle
 * is normalised here instead of changing it.
 */

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

/** Cut at the first tab. Not a regex: `.` stops at a lone CR, which makes `/\t.*$/` quadratic. */
function beforeTab(line: string): string {
  const tab = line.indexOf('\t');
  return tab === -1 ? line : line.slice(0, tab);
}

/** Path of a `--- ` / `+++ ` header, without the prefix and a trailing timestamp. */
function headerPath(line: string): string {
  return beforeTab(line.slice(4))
    .trim()
    .replace(/^[ab]\//, '');
}

/**
 * Make a pasted diff readable for the parser and for map-reduce slicing:
 *  - a file block with only `---` / `+++` headers gets its `diff --git` line;
 *  - a timestamp after the path is removed;
 *  - blank lines after a finished hunk are removed (the parser would count each
 *    as one more new-side line).
 *
 * The lines left in a hunk are counted from its `@@` header, so a deleted line
 * that itself starts with `-- ` is not taken for a file header. Hand-written
 * diffs often have wrong counts; a `---` / `+++` / `@@` triple that cannot be
 * the last two lines of the hunk therefore still starts a new file.
 */
export function normalizeCaseDiff(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let oldLeft = 0;
  let newLeft = 0;
  let sawHunk = false;
  /** The current block already has a `diff --git` line and no headers yet. */
  let gitHeaderOpen = false;

  const trimBlankTail = () => {
    if (!sawHunk || oldLeft > 0 || newLeft > 0) return;
    while (out.length > 0 && out[out.length - 1] === '') out.pop();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    if (line.startsWith('diff --git ')) {
      oldLeft = newLeft = 0;
      trimBlankTail();
      sawHunk = false;
      gitHeaderOpen = true;
      out.push(line);
      continue;
    }

    const hunk = HUNK_HEADER.exec(line);
    if (hunk) {
      oldLeft = newLeft = 0;
      trimBlankTail();
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
      newLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
      sawHunk = true;
      gitHeaderOpen = false;
      out.push(line);
      continue;
    }

    const next = lines[i + 1];
    if (line.startsWith('--- ') && next?.startsWith('+++ ')) {
      const inHunk = oldLeft > 0 || newLeft > 0;
      const lastTwoLines = oldLeft === 1 && newLeft === 1;
      if (!inHunk || (!lastTwoLines && HUNK_HEADER.test(lines[i + 2] ?? ''))) {
        oldLeft = newLeft = 0;
        trimBlankTail();
        const oldPath = headerPath(line);
        const newPath = headerPath(next);
        const path = newPath === '/dev/null' ? oldPath : newPath;
        if (!gitHeaderOpen) out.push(`diff --git a/${path} b/${path}`);
        out.push(beforeTab(line), beforeTab(next));
        sawHunk = false;
        gitHeaderOpen = false;
        i++;
        continue;
      }
    }

    out.push(line);
    if (line.startsWith('+')) newLeft = Math.max(0, newLeft - 1);
    else if (line.startsWith('-')) oldLeft = Math.max(0, oldLeft - 1);
    else if (!line.startsWith('\\')) {
      oldLeft = Math.max(0, oldLeft - 1);
      newLeft = Math.max(0, newLeft - 1);
    }
  }

  // The end of the text closes the last hunk, whatever its header promised.
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

/** Normalise and parse: the exact diff that validation, the agent and grounding see. */
export function parseCaseDiff(text: string): UnifiedDiff {
  return parseUnifiedDiff(normalizeCaseDiff(text));
}

/** One file's diff from its stored `pr_files` patch. */
export function fileDiffFromPatch(path: string, patch: string): string {
  return [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, patch].join('\n');
}

export function isDiffTooLarge(diff: string): boolean {
  return Buffer.byteLength(diff, 'utf8') > MAX_CASE_DIFF_BYTES;
}

export const DIFF_LIMIT_MESSAGE = `The diff is larger than the limit of ${MAX_CASE_DIFF_BYTES / 1024} KB`;

export type CaseField =
  | 'input_diff'
  | 'expected_output.file'
  | 'expected_output.start_line'
  | 'expected_output.end_line';

export interface CaseProblem {
  field: CaseField;
  message: string;
}

/**
 * The first problem that makes a case useless, or null. Ranges are tested
 * against the same new-side lines that grounding uses, so a saved `must_find`
 * case can always be met.
 */
export function validateCase(diff: string, expectation: EvalExpectation): CaseProblem | null {
  if (isDiffTooLarge(diff)) return { field: 'input_diff', message: DIFF_LIMIT_MESSAGE };

  const linesByFile = new Map<string, number[]>();
  for (const file of parseCaseDiff(diff).files) {
    const lines = file.hunks.flatMap((h) => h.newLineNumbers);
    if (lines.length === 0) continue;
    linesByFile.set(file.path, [...(linesByFile.get(file.path) ?? []), ...lines]);
  }
  if (linesByFile.size === 0) {
    return { field: 'input_diff', message: 'No changed file can be read from the diff' };
  }
  if ('whole_diff' in expectation) return null;

  const lines = linesByFile.get(expectation.file);
  if (!lines) {
    return { field: 'expected_output.file', message: `File '${expectation.file}' is not in the diff` };
  }
  const { start_line: start, end_line: end } = expectation;
  if (start > end) {
    return { field: 'expected_output.end_line', message: 'The end line is before the start line' };
  }
  if (!lines.some((n) => n >= start && n <= end)) {
    return {
      field: 'expected_output.start_line',
      message: `Lines ${start}-${end} are not on the new side of the diff of '${expectation.file}'`,
    };
  }
  return null;
}
