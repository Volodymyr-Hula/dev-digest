import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { MAX_CHECKOUT_FILE_BYTES } from '../../platform/contained-read.js';
import { PROJECT_CONTEXT_LIMITS } from '@devdigest/shared';
import { EXCLUDED_SEGMENTS, READ_REASON } from './constants.js';
import { isMarkdownPath, matchesAny } from './helpers.js';

/**
 * Filesystem side of project context: list and read Markdown docs of a clone.
 * Application-layer fs access without a port, like `repo-intel/pipeline/walk.ts`
 * (local clone reads are not a swappable external system). Unlike
 * `platform/contained-read.ts` it reports WHY a read failed, because a missing
 * doc and an unreadable one are different statuses (AC-070, AC-071).
 */

export interface ListedDoc {
  /** Repo-relative, forward slashes. */
  path: string;
  size: number;
  mtimeMs: number;
}

export interface ListResult {
  docs: ListedDoc[];
  /** More than `maxListed` docs matched; only the first by path are returned. */
  truncated: boolean;
}

export type ReadResult =
  | { ok: true; content: string }
  | { ok: false; status: 'missing' | 'unreadable'; reason: string };

/** A repo counts as cloned when it has a recorded clone path and `<root>/.git` exists. */
export async function isCloned(clonePath: string | null, root: string): Promise<boolean> {
  if (!clonePath) return false;
  try {
    await stat(join(root, '.git'));
    return true;
  } catch {
    return false;
  }
}

/**
 * Walk `root` and list Markdown files matching `matchers`. Skips symlinks,
 * `.git`/`node_modules`, files over 2 MB and non-matching files (AC-006);
 * sorted by path, capped at `maxListed` (AC-007).
 */
export async function listDocs(
  root: string,
  matchers: readonly RegExp[],
  maxListed: number = PROJECT_CONTEXT_LIMITS.maxListed,
): Promise<ListResult> {
  const found: ListedDoc[] = [];
  await walkDir(root, root, matchers, found);
  found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (found.length > maxListed) return { docs: found.slice(0, maxListed), truncated: true };
  return { docs: found, truncated: false };
}

async function walkDir(
  root: string,
  dir: string,
  matchers: readonly RegExp[],
  out: ListedDoc[],
): Promise<void> {
  let entries: Dirent[];
  try {
    entries = (await readdir(dir, { withFileTypes: true })) as Dirent[];
  } catch {
    return; // unreadable directory: list what we can
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const name = entry.name;
    if (entry.isDirectory()) {
      if (EXCLUDED_SEGMENTS.has(name)) continue;
      await walkDir(root, join(dir, name), matchers, out);
      continue;
    }
    if (!entry.isFile() || !isMarkdownPath(name)) continue;
    const full = join(dir, name);
    const rel = relative(root, full).split(sep).join('/');
    if (!matchesAny(rel, matchers)) continue;
    try {
      const info = await stat(full);
      if (info.size > MAX_CHECKOUT_FILE_BYTES) continue;
      out.push({ path: rel, size: info.size, mtimeMs: info.mtimeMs });
    } catch {
      continue;
    }
  }
}

function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/**
 * Read one repo-relative doc from a clone. The caller has already validated the
 * path (`validateDocPath`); this adds the filesystem checks: not a symlink,
 * a regular file, at most 2 MB, still inside the clone after `realpath`, and
 * valid UTF-8.
 */
export async function readDoc(root: string, rel: string): Promise<ReadResult> {
  const unreadable = (reason: string): ReadResult => ({ ok: false, status: 'unreadable', reason });
  if (!rel || isAbsolute(rel) || rel.includes('\0')) return unreadable(READ_REASON.invalidPath);

  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch {
    return unreadable(READ_REASON.notCloned);
  }
  const target = resolve(realRoot, rel);

  try {
    const link = await lstat(target);
    if (link.isSymbolicLink()) return unreadable(READ_REASON.symlink);
    if (!link.isFile()) return unreadable(READ_REASON.notAFile);
    if (link.size > MAX_CHECKOUT_FILE_BYTES) return unreadable(READ_REASON.tooLarge);

    // A parent directory may be a symlink out of the clone.
    const real = await realpath(target);
    const prefix = realRoot.endsWith(sep) ? realRoot : realRoot + sep;
    if (!real.startsWith(prefix)) return unreadable(READ_REASON.outsideClone);

    const buf = await readFile(real);
    if (buf.length > MAX_CHECKOUT_FILE_BYTES) return unreadable(READ_REASON.tooLarge);
    try {
      return { ok: true, content: new TextDecoder('utf-8', { fatal: true }).decode(buf) };
    } catch {
      return unreadable(READ_REASON.notUtf8);
    }
  } catch (err) {
    if (isMissing(err)) return { ok: false, status: 'missing', reason: 'not_found' };
    return unreadable(READ_REASON.ioError);
  }
}
