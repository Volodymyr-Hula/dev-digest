/* diff-files.ts — the new-side file paths of a pasted unified diff. */

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

/** Path of a `+++ ` header line: strips `b/`, a trailing tab timestamp and /dev/null. */
function pathFromHeader(raw: string): string | null {
  const path = (raw.split("\t")[0] ?? "").trim();
  if (!path || path === "/dev/null") return null;
  return path.startsWith("b/") ? path.slice(2) : path;
}

/**
 * Unique new-side paths of a diff, in order of appearance. Works for `diff --git` diffs and for
 * bare `---`/`+++` header diffs (both carry `+++`). The lines of each `@@` hunk are counted, so a deleted line
 * `--- foo` or an added line `+++ foo` inside a hunk is not mistaken for a file header. Hand-written
 * diffs often have wrong counts, so a `---`/`+++`/`@@` triple that cannot be the hunk's last two
 * lines still starts a new file (same rule as the API: `server/src/modules/evals/diff.ts`).
 */
export function diffFiles(diff: string): string[] {
  const files: string[] = [];
  const add = (p: string | null) => {
    if (p && !files.includes(p)) files.push(p);
  };

  const lines = diff.split(/\r?\n/);
  let oldLeft = 0;
  let newLeft = 0;
  // Only `+++` headers name a file: a pure delete (`+++ /dev/null`) has no new side.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (oldLeft > 0 || newLeft > 0) {
      const startsFile =
        line.startsWith("diff --git ") ||
        HUNK_HEADER.test(line) ||
        (line.startsWith("--- ") &&
          (lines[i + 1] ?? "").startsWith("+++ ") &&
          HUNK_HEADER.test(lines[i + 2] ?? "") &&
          !(oldLeft === 1 && newLeft === 1));
      if (startsFile) {
        oldLeft = newLeft = 0;
        i--; // read the line again, outside the hunk
        continue;
      }
      const c = line[0];
      if (c === "+") newLeft--;
      else if (c === "-") oldLeft--;
      else if (c === "\\") {
        // "\ No newline at end of file" belongs to no side
      } else {
        oldLeft--;
        newLeft--;
      }
      continue;
    }
    const hunk = HUNK_HEADER.exec(line);
    if (hunk) {
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
      newLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
      continue;
    }
    if (line.startsWith("+++ ")) add(pathFromHeader(line.slice(4)));
  }
  return files;
}
