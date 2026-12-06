import { readdir, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { join } from 'node:path';
import { readContainedFile } from '../../platform/contained-read.js';
import {
  LOCKFILE_NAMES,
  NESTED_SETUP_PATTERNS,
  ROOT_SETUP_PATTERNS,
  SETUP_EXCLUDED_DIRS,
  SETUP_MAX_BYTES,
  SETUP_MAX_DIRS,
  SETUP_MAX_FILES,
  TODO_LINE_CHARS,
  TODO_MAX_LINES,
} from './constants.js';
import type { SetupSource, TodoLine } from './types.js';

/**
 * Filesystem side of the onboarding generation: find and read the files that
 * tell how to run a repo (AC-060), from the local clone. Application-layer fs
 * access without a port, like `project-context/discovery.ts` (local clone reads
 * are not a swappable external system). Nothing here executes repo content (AC-066).
 */

/** A repo counts as cloned when `<root>/.git` exists. */
export async function isCloned(root: string): Promise<boolean> {
  try {
    await stat(join(root, '.git'));
    return true;
  } catch {
    return false;
  }
}

/** Is this root-level file name a setup source (README*, package.json, compose, lockfile, …)? */
export function isRootSetupName(name: string): boolean {
  return LOCKFILE_NAMES.has(name) || ROOT_SETUP_PATTERNS.some((re) => re.test(name));
}

/** Is this file name, one directory below the root, a setup source (`package.json` / `README*`)? */
export function isNestedSetupName(name: string): boolean {
  return NESTED_SETUP_PATTERNS.some((re) => re.test(name));
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

async function entriesOf(dir: string): Promise<Dirent[]> {
  try {
    return (await readdir(dir, { withFileTypes: true })) as Dirent[];
  } catch {
    return [];
  }
}

/** Repo-relative paths of the setup files, root files first, then one level below; each group by path. */
async function candidatePaths(root: string): Promise<string[]> {
  const top = await entriesOf(root);
  const rootFiles = top
    .filter((e) => e.isFile() && isRootSetupName(e.name)) // symlinks are neither file nor directory here
    .map((e) => e.name)
    .sort(byName);
  const dirs = top
    .filter((e) => e.isDirectory() && !SETUP_EXCLUDED_DIRS.has(e.name))
    .map((e) => e.name)
    .sort(byName)
    .slice(0, SETUP_MAX_DIRS);
  const nested: string[] = [];
  for (const dir of dirs) {
    for (const e of await entriesOf(join(root, dir))) {
      if (e.isFile() && isNestedSetupName(e.name)) nested.push(`${dir}/${e.name}`);
    }
  }
  return [...rootFiles, ...nested.sort(byName)];
}

/**
 * The setup sources of a clone, at most `SETUP_MAX_FILES`: root files first,
 * then `package.json` / `README*` one level below. Every read goes through
 * `readContainedFile` (a symlink out of the clone, an oversize or unreadable
 * file is skipped). Lockfiles are listed without content.
 */
export async function discoverSetupSources(root: string): Promise<SetupSource[]> {
  const out: SetupSource[] = [];
  for (const path of await candidatePaths(root)) {
    if (out.length >= SETUP_MAX_FILES) break;
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (LOCKFILE_NAMES.has(name)) {
      out.push({ path, content: '' });
      continue;
    }
    const content = await readContainedFile(root, path, { maxBytes: SETUP_MAX_BYTES });
    if (content !== null) out.push({ path, content });
  }
  return out;
}

/**
 * `TODO` / `FIXME` comment lines of the given files, in file then line order
 * (first-task candidates, AC-071). At most `max` lines, each cut to `lineChars`.
 */
export function scanTodos(
  files: readonly { path: string; content: string }[],
  max: number = TODO_MAX_LINES,
  lineChars: number = TODO_LINE_CHARS,
): TodoLine[] {
  const out: TodoLine[] = [];
  for (const file of files) {
    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (out.length >= max) return out;
      const text = lines[i]!.trim();
      if (!/\b(TODO|FIXME)\b/.test(text)) continue;
      out.push({ path: file.path, line: i + 1, text: text.slice(0, lineChars) });
    }
  }
  return out;
}
