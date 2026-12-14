import { describe, it, expect } from 'vitest';
import {
  DIFF_LIMIT_MESSAGE,
  fileDiffFromPatch,
  isDiffTooLarge,
  normalizeCaseDiff,
  parseCaseDiff,
  validateCase,
} from '../src/modules/evals/diff.js';
import { MAX_CASE_DIFF_BYTES } from '../src/modules/evals/constants.js';

/**
 * Case diffs (spec: specs/agent-evals.md AC-027, AC-028, AC-029, EC-06, NFR-01).
 * Pure functions: no I/O, no clock.
 */

const LIMIT = 200 * 1024; // the contract says 200 KB; the constant must agree
const bytes = (s: string) => Buffer.byteLength(s, 'utf8');
const pathsOf = (text: string) => parseCaseDiff(text).files.map((f) => f.path);
const mustFind = (file: string, start_line: number, end_line: number) =>
  ({ type: 'must_find', file, start_line, end_line }) as const;

/** A one-file diff that adds `lines` at line 1 of `a.ts`. */
const addDiff = (...lines: string[]) =>
  [
    'diff --git a/a.ts b/a.ts',
    '--- a/a.ts',
    '+++ b/a.ts',
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join('\n');

describe('normalizeCaseDiff / parseCaseDiff', () => {
  it('AC-027: a multi-file paste with only ---/+++ headers becomes one file block per file', () => {
    const paste = [
      '--- a/src/one.ts',
      '+++ b/src/one.ts',
      '@@ -1,2 +1,3 @@',
      ' keep',
      '+added one',
      ' keep2',
      '--- a/src/two.ts',
      '+++ b/src/two.ts',
      '@@ -5,1 +5,2 @@',
      ' ctx',
      '+added two',
    ].join('\n');

    const parsed = parseCaseDiff(paste);

    // Each header pair opens its own file; the raw parser alone would fuse them into one.
    expect(parsed.files.map((f) => f.path)).toEqual(['src/one.ts', 'src/two.ts']);
    // New-side lines of file one: keep(1), added(2), keep2(3).
    expect(parsed.files[0]!.hunks[0]!.newLineNumbers).toEqual([1, 2, 3]);
    // New-side lines of file two start at 5: ctx(5), added(6).
    expect(parsed.files[1]!.hunks[0]!.newLineNumbers).toEqual([5, 6]);
  });

  it('AC-027: a block that already has a diff --git line does not get a second one', () => {
    const text = addDiff('x', 'y');

    const out = normalizeCaseDiff(text);

    // Nothing to repair: the text is returned as it came.
    expect(out).toBe(text);
  });

  it('AC-027: a deleted line starting with "-- " inside a hunk is content, not a file header', () => {
    // SQL comment `-- old` deleted and `++ ` style added line make "--- old" / "+++ new" look like a header pair.
    const paste = [
      '--- a/q.sql',
      '+++ b/q.sql',
      '@@ -1,2 +1,2 @@',
      ' select 1;',
      '--- old comment',
      '+++ new comment',
      '--- a/r.sql',
      '+++ b/r.sql',
      '@@ -1,1 +1,2 @@',
      ' select 2;',
      '+select 3;',
    ].join('\n');

    const out = normalizeCaseDiff(paste);

    // Exactly two files: the pair inside the hunk is not turned into a third `diff --git` block.
    expect(out.split('\n').filter((l) => l.startsWith('diff --git '))).toEqual([
      'diff --git a/q.sql b/q.sql',
      'diff --git a/r.sql b/r.sql',
    ]);
    // The in-hunk lines survive untouched.
    expect(out).toContain('\n--- old comment\n+++ new comment\n');
  });

  it('AC-027: a deleted "-- " line followed by a normal added line keeps both files and their lines', () => {
    const paste = [
      '--- a/q.sql',
      '+++ b/q.sql',
      '@@ -1,2 +1,2 @@',
      ' select 1;',
      '--- drop comment',
      '+-- new comment',
      '--- a/r.sql',
      '+++ b/r.sql',
      '@@ -1 +1 @@',
      '-old',
      '+new',
    ].join('\n');

    const parsed = parseCaseDiff(paste);

    // Both files are found; the deleted comment line did not open or rename a file.
    expect(parsed.files.map((f) => f.path)).toEqual(['q.sql', 'r.sql']);
    // The deleted comment consumes no new-side line: select(1), added comment(2).
    expect(parsed.files[0]!.hunks[0]!.newLineNumbers).toEqual([1, 2]);
  });

  it('AC-027: hunk counts that promise more lines than exist (design sample 6/7 with 5 lines) still let the next file start', () => {
    // `@@ -10,6 +10,7 @@` but only five lines follow: the next ---/+++/@@ triple must still open a file.
    const paste = [
      '--- a/src/first.ts',
      '+++ b/src/first.ts',
      '@@ -10,6 +10,7 @@',
      ' ctx1',
      ' ctx2',
      '-old',
      '+new1',
      '+new2',
      '--- a/src/second.ts',
      '+++ b/src/second.ts',
      '@@ -1,1 +1,2 @@',
      ' c',
      '+added',
    ].join('\n');

    const parsed = parseCaseDiff(paste);

    // Two files, not one file with a swallowed second header.
    expect(parsed.files.map((f) => f.path)).toEqual(['src/first.ts', 'src/second.ts']);
    // First file: ctx1(10), ctx2(11), new1(12), new2(13).
    expect(parsed.files[0]!.hunks[0]!.newLineNumbers).toEqual([10, 11, 12, 13]);
    // Second file: c(1), added(2).
    expect(parsed.files[1]!.hunks[0]!.newLineNumbers).toEqual([1, 2]);
  });

  it('AC-027: trailing blank lines are not counted as new-side lines', () => {
    const text = `${addDiff('one', 'two')}\n\n\n`;

    const hunk = parseCaseDiff(text).files[0]!.hunks[0]!;

    // The hunk adds two lines (1 and 2); the empty strings after the final newline are no lines.
    expect(hunk.newLineNumbers).toEqual([1, 2]);
  });

  it('AC-027: blank lines between hunks are dropped, while a blank context line inside a hunk is kept', () => {
    const paste = [
      'diff --git a/a.ts b/a.ts',
      '--- a/a.ts',
      '+++ b/a.ts',
      '@@ -1,3 +1,4 @@',
      ' first',
      '', // an editor stripped the single space of an empty context line
      ' third',
      '+added',
      '', // separator after a finished hunk
      '@@ -20,1 +21,2 @@',
      ' tail',
      '+tail2',
      '',
    ].join('\n');

    const hunks = parseCaseDiff(paste).files[0]!.hunks;

    // First hunk: first(1), blank context(2), third(3), added(4); the separator is not a fifth line.
    expect(hunks[0]!.newLineNumbers).toEqual([1, 2, 3, 4]);
    // Second hunk starts at 21: tail(21), tail2(22).
    expect(hunks[1]!.newLineNumbers).toEqual([21, 22]);
  });

  it('AC-027: tab-separated timestamps after header paths are removed', () => {
    const paste = [
      '--- a/src/x.ts\t2026-01-15 10:00:00.000000000 +0000',
      '+++ b/src/x.ts\t2026-01-15 10:05:00.000000000 +0000',
      '@@ -1 +1 @@',
      '-a',
      '+b',
    ].join('\n');

    const out = normalizeCaseDiff(paste);

    // The path is clean in the generated `diff --git` line and in both header lines.
    expect(out.split('\n').slice(0, 3)).toEqual([
      'diff --git a/src/x.ts b/src/x.ts',
      '--- a/src/x.ts',
      '+++ b/src/x.ts',
    ]);
    // The parser therefore reports the real path.
    expect(pathsOf(paste)).toEqual(['src/x.ts']);
  });

  it('AC-027: CRLF line endings give the same result as LF', () => {
    const lf = [
      '--- a/src/x.ts',
      '+++ b/src/x.ts',
      '@@ -1,1 +1,2 @@',
      ' keep',
      '+added',
    ].join('\n');

    const crlf = lf.replaceAll('\n', '\r\n');

    // No carriage return survives, and the result equals the LF paste.
    expect(normalizeCaseDiff(crlf)).not.toContain('\r');
    expect(normalizeCaseDiff(crlf)).toBe(normalizeCaseDiff(lf));
    expect(parseCaseDiff(crlf).files[0]!.path).toBe('src/x.ts');
  });

  it('AC-027: a new file (--- /dev/null) is named after its new path', () => {
    const paste = ['--- /dev/null', '+++ b/src/new.ts', '@@ -0,0 +1,2 @@', '+a', '+b'].join('\n');

    // The `diff --git` line must carry the new path, not /dev/null.
    expect(normalizeCaseDiff(paste).split('\n')[0]).toBe('diff --git a/src/new.ts b/src/new.ts');
    expect(pathsOf(paste)).toEqual(['src/new.ts']);
  });
});

describe('validateCase', () => {
  it('AC-027: a readable diff and a range on its new side is valid', () => {
    // Lines 2-3 of a.ts are added by the diff.
    expect(validateCase(addDiff('a', 'b', 'c'), mustFind('a.ts', 2, 3))).toBeNull();
  });

  it('AC-027: a range that only partly overlaps the new side is valid (grounding needs an intersection)', () => {
    // The diff covers lines 1-2; the range 2-9 intersects it.
    expect(validateCase(addDiff('a', 'b'), mustFind('a.ts', 2, 9))).toBeNull();
  });

  it('AC-027: a whole_diff expectation needs only a readable diff', () => {
    // Nothing to check for file or lines.
    expect(validateCase(addDiff('a'), { type: 'must_not_flag', whole_diff: true })).toBeNull();
  });

  it.each([
    ['prose', 'please review my code, it is great'],
    [
      'a deletion-only diff',
      ['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -1,2 +0,0 @@', '-one', '-two'].join('\n'),
    ],
    [
      'a binary diff',
      ['diff --git a/logo.png b/logo.png', 'Binary files a/logo.png and b/logo.png differ'].join('\n'),
    ],
    [
      'a pure rename',
      [
        'diff --git a/old.ts b/new.ts',
        'similarity index 100%',
        'rename from old.ts',
        'rename to new.ts',
      ].join('\n'),
    ],
    ['an empty text', ''],
  ])('EC-06 / AC-028: %s is rejected on field input_diff', (_name, diff) => {
    const problem = validateCase(diff, mustFind('a.ts', 1, 1));

    // No changed line can be cited, so the diff is the problem (not the expectation), even with a whole_diff.
    expect(problem?.field).toBe('input_diff');
    expect(problem?.message).toMatch(/no changed file/i);
    expect(validateCase(diff, { type: 'must_not_flag', whole_diff: true })?.field).toBe('input_diff');
  });

  it('AC-029: a file that is not in the diff is a field error on expected_output.file', () => {
    const problem = validateCase(addDiff('a'), mustFind('other.ts', 1, 1));

    // The message names the missing file so the user can fix the field.
    expect(problem).toEqual({
      field: 'expected_output.file',
      message: expect.stringContaining('other.ts'),
    });
  });

  it('AC-029: an end line before the start line is a field error on expected_output.end_line', () => {
    const problem = validateCase(addDiff('a', 'b', 'c'), mustFind('a.ts', 3, 1));

    expect(problem?.field).toBe('expected_output.end_line');
  });

  it('AC-029: lines outside the new side are a field error on expected_output.start_line', () => {
    const problem = validateCase(addDiff('a', 'b'), mustFind('a.ts', 50, 60));

    // The message names the range and the file.
    expect(problem?.field).toBe('expected_output.start_line');
    expect(problem?.message).toContain('50-60');
    expect(problem?.message).toContain('a.ts');
  });

  it('AC-029: lines of an earlier hunk in the same file count as new side', () => {
    const diff = [
      'diff --git a/a.ts b/a.ts',
      '--- a/a.ts',
      '+++ b/a.ts',
      '@@ -1,1 +1,2 @@',
      ' x',
      '+y',
      '@@ -100,1 +101,2 @@',
      ' p',
      '+q',
    ].join('\n');

    // Line 101 belongs to the second hunk; line 50 is in neither.
    expect(validateCase(diff, mustFind('a.ts', 101, 101))).toBeNull();
    expect(validateCase(diff, mustFind('a.ts', 50, 50))?.field).toBe('expected_output.start_line');
  });
});

describe('diff size limit (NFR-01, AC-028)', () => {
  /** A valid diff of exactly `total` UTF-8 bytes, padded with ASCII in the added line. */
  function diffOfBytes(total: number, filler = ''): string {
    const base = addDiff(`${filler}`);
    const pad = total - bytes(base);
    return addDiff(`${filler}${'x'.repeat(pad)}`);
  }

  it('NFR-01: the limit constant is 200 KB', () => {
    // The contract says 200 KB, i.e. 204 800 bytes.
    expect(MAX_CASE_DIFF_BYTES).toBe(LIMIT);
  });

  it('NFR-01: a diff of exactly 200 KB is accepted and one byte more is rejected on input_diff', () => {
    const atLimit = diffOfBytes(LIMIT);
    const over = diffOfBytes(LIMIT + 1);
    expect(bytes(atLimit)).toBe(LIMIT);
    expect(bytes(over)).toBe(LIMIT + 1);

    // At the limit the diff is still valid.
    expect(isDiffTooLarge(atLimit)).toBe(false);
    expect(validateCase(atLimit, mustFind('a.ts', 1, 1))).toBeNull();
    // One byte over is rejected with the limit message.
    expect(isDiffTooLarge(over)).toBe(true);
    expect(validateCase(over, mustFind('a.ts', 1, 1))).toEqual({
      field: 'input_diff',
      message: DIFF_LIMIT_MESSAGE,
    });
    expect(DIFF_LIMIT_MESSAGE).toMatch(/200 KB/);
  });

  it('NFR-01: the limit counts bytes, not characters (2-byte and 3-byte characters)', () => {
    const twoByte = addDiff('é'.repeat(LIMIT / 2)); // 102 400 characters, 204 800 bytes + header
    const threeByte = addDiff('€'.repeat(70_000)); // 70 000 characters, 210 000 bytes

    // Fewer characters than the limit, but more bytes: both are too large.
    expect(twoByte.length).toBeLessThan(LIMIT);
    expect(isDiffTooLarge(twoByte)).toBe(true);
    expect(threeByte.length).toBeLessThan(LIMIT);
    expect(isDiffTooLarge(threeByte)).toBe(true);
    expect(validateCase(threeByte, mustFind('a.ts', 1, 1))?.field).toBe('input_diff');
  });

  it('NFR-01: multi-byte text that fits in bytes is accepted', () => {
    // 1 000 two-byte characters are far below the limit.
    expect(isDiffTooLarge(addDiff('é'.repeat(1000)))).toBe(false);
  });
});

describe('fileDiffFromPatch', () => {
  it('AC-005 / AC-027: wraps a stored patch into a one-file diff that parses to that file and its lines', () => {
    const patch = ['@@ -3,2 +3,3 @@', ' ctx', '-old', '+new1', '+new2'].join('\n');

    const diff = fileDiffFromPatch('src/deep/a.ts', patch);
    const parsed = parseCaseDiff(diff);

    // Header lines name the file once, and the patch follows unchanged.
    expect(diff.split('\n').slice(0, 3)).toEqual([
      'diff --git a/src/deep/a.ts b/src/deep/a.ts',
      '--- a/src/deep/a.ts',
      '+++ b/src/deep/a.ts',
    ]);
    expect(diff.endsWith(patch)).toBe(true);
    // Exactly the one file; new-side lines: ctx(3), new1(4), new2(5).
    expect(parsed.files.map((f) => f.path)).toEqual(['src/deep/a.ts']);
    expect(parsed.files[0]!.hunks[0]!.newLineNumbers).toEqual([3, 4, 5]);
    // A finding range inside the patch is a valid case range; a range in another file is not.
    expect(validateCase(diff, mustFind('src/deep/a.ts', 4, 5))).toBeNull();
    expect(validateCase(diff, mustFind('src/other.ts', 4, 5))?.field).toBe('expected_output.file');
  });
});
