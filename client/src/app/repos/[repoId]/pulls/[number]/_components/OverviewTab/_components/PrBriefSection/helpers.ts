/** Pure helpers of the PR Brief section. */

/** A model-produced file reference: `path`, `path:line` or `path:start-end`. */
export interface FileRef {
  path: string;
  /** First line of the ref; null when the ref names only the file. */
  line: number | null;
  /** Last line of a `start-end` range; null otherwise. */
  endLine: number | null;
}

const REF_RE = /^(.*?):(\d+)(?:-(\d+))?$/;

/** Split `path[:line[-line]]` into its parts; a ref without a numeric suffix is the whole path. */
export function parseFileRef(ref: string): FileRef {
  const m = REF_RE.exec(ref);
  if (!m) return { path: ref, line: null, endLine: null };
  return { path: m[1]!, line: Number(m[2]), endLine: m[3] != null ? Number(m[3]) : null };
}

/** Inverse of `parseFileRef`: `path[:line[-line]]`. */
export function formatRef(ref: FileRef): string {
  if (ref.line == null) return ref.path;
  return ref.endLine != null ? `${ref.path}:${ref.line}-${ref.endLine}` : `${ref.path}:${ref.line}`;
}

/** First seven characters of a commit SHA. */
export function sha7(sha: string): string {
  return sha.slice(0, 7);
}
