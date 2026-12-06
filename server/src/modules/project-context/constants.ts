import type { ProjectDocType } from '@devdigest/shared';

/** Directory names that decide a document's type; the nearest one wins (AC-004). */
export const DOC_TYPE_SEGMENTS: ReadonlySet<string> = new Set(['specs', 'docs', 'insights']);
export const DEFAULT_DOC_TYPE: ProjectDocType = 'other';

/** Path segments that are never listed (AC-006) and therefore never accepted (AC-010). */
export const EXCLUDED_SEGMENTS: ReadonlySet<string> = new Set(['.git', 'node_modules']);

/** Longest accepted repo-relative path (same bound as `ProjectDocPath`). */
export const MAX_DOC_PATH_LENGTH = 1024;

/** In-memory token-count cache: cleared when it grows past this many entries. */
export const TOKEN_CACHE_MAX_ENTRIES = 5000;

/** Files read in parallel while counting tokens for a listing. */
export const LIST_READ_CONCURRENCY = 16;

/** Why a path was rejected before touching the filesystem (AC-010). */
export const PATH_REJECTION = {
  empty: 'empty',
  tooLong: 'too_long',
  nul: 'nul_byte',
  backslash: 'backslash',
  absolute: 'absolute',
  emptySegment: 'empty_segment',
  dotSegment: 'dot_segment',
  parentSegment: 'parent_segment',
  notMarkdown: 'not_markdown',
  excludedDir: 'excluded_dir',
  noGlobMatch: 'no_glob_match',
} as const;
export type PathRejection = (typeof PATH_REJECTION)[keyof typeof PATH_REJECTION];

/** Reasons recorded for a document that could not be read (AC-071). */
export const READ_REASON = {
  notCloned: 'not_cloned',
  invalidPath: 'invalid_path',
  symlink: 'symlink',
  outsideClone: 'outside_clone',
  notAFile: 'not_a_file',
  tooLarge: 'too_large',
  notUtf8: 'not_utf8',
  ioError: 'io_error',
} as const;
