/* line-diff.ts — pure line diff (LCS) of two texts, for the eval prompt comparison. */

export type LineDiffEntry = { type: "same" | "added" | "removed"; text: string };

/** Largest LCS table (cells) built for the differing middle; beyond it the middle is replaced wholesale. */
const MAX_TABLE_CELLS = 4_000_000;

function toLines(text: string): string[] {
  return text === "" ? [] : text.split(/\r?\n/);
}

/**
 * Line diff of `a` → `b`: removed lines of `a`, added lines of `b`, common lines in order.
 * The common prefix and suffix are trimmed first; the rest uses an LCS table. When that table
 * would be too large, the differing middle is reported as all removed then all added.
 */
export function lineDiff(a: string, b: string): LineDiffEntry[] {
  const x = toLines(a);
  const y = toLines(b);

  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let endX = x.length;
  let endY = y.length;
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) {
    endX--;
    endY--;
  }

  const out: LineDiffEntry[] = [];
  for (let i = 0; i < start; i++) out.push({ type: "same", text: x[i]! });

  const n = endX - start;
  const m = endY - start;
  if (n > 0 && m > 0 && (n + 1) * (m + 1) <= MAX_TABLE_CELLS) {
    const w = m + 1;
    // lcs[i * w + j]: LCS length of the middle of x from i and of y from j.
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] =
          x[start + i] === y[start + j]
            ? lcs[(i + 1) * w + j + 1]! + 1
            : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (x[start + i] === y[start + j]) {
        out.push({ type: "same", text: x[start + i]! });
        i++;
        j++;
      } else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) {
        out.push({ type: "removed", text: x[start + i]! });
        i++;
      } else {
        out.push({ type: "added", text: y[start + j]! });
        j++;
      }
    }
    for (; i < n; i++) out.push({ type: "removed", text: x[start + i]! });
    for (; j < m; j++) out.push({ type: "added", text: y[start + j]! });
  } else {
    for (let i = start; i < endX; i++) out.push({ type: "removed", text: x[i]! });
    for (let j = start; j < endY; j++) out.push({ type: "added", text: y[j]! });
  }

  for (let i = endX; i < x.length; i++) out.push({ type: "same", text: x[i]! });
  return out;
}
