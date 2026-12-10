import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { RepoRef } from '@devdigest/shared';
import { MockGitClient, type MockGitOptions } from '../../src/adapters/mocks.js';
import * as t from '../../src/db/schema.js';
import type { PgFixture } from './pg.js';

/**
 * Helpers for the project-context integration tests (SPEC-01): a git mock whose
 * clone directory is a real temp dir, and a builder that lays out a fake clone
 * (`<root>/<owner>/<name>/.git` + files) and the matching `repos` row.
 */

/** `MockGitClient` whose `clonePathFor` points into a temp dir instead of `/mock/clones`. */
export class TempCloneGit extends MockGitClient {
  constructor(
    readonly cloneRoot: string,
    gitOpts: MockGitOptions = {},
  ) {
    super(gitOpts);
  }

  override clonePathFor(repo: RepoRef): string {
    return join(this.cloneRoot, repo.owner, repo.name);
  }
}

export function makeCloneRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'devdigest-project-context-'));
}

/** Write `files` (repo-relative path → text) under the clone dir of `repo`; `.git/` makes it a clone. */
export async function writeClone(
  cloneRoot: string,
  repo: RepoRef,
  files: Record<string, string>,
  opts: { gitDir?: boolean } = {},
): Promise<string> {
  const dir = join(cloneRoot, repo.owner, repo.name);
  await mkdir(dir, { recursive: true });
  if (opts.gitDir !== false) await mkdir(join(dir, '.git'), { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    const file = join(dir, rel);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  }
  return dir;
}

let repoSeq = 0;

/**
 * Insert a `repos` row. With `files` it also lays out the clone and records
 * `clone_path`; without, the repo is "not cloned" (`clone_path` null).
 */
export async function insertRepo(
  db: PgFixture['handle']['db'],
  workspaceId: string,
  cloneRoot: string,
  files?: Record<string, string>,
) {
  const name = `pc-repo-${repoSeq++}`;
  const owner = 'acme';
  const clonePath = files ? await writeClone(cloneRoot, { owner, name }, files) : null;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner, name, fullName: `${owner}/${name}`, clonePath })
    .returning();
  return repo!;
}
