import type { Container } from '../../platform/container.js';
import type { UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import { safeDbError } from '../../platform/db-error.js';
import type { RunLogger } from '../../platform/run-logger.js';
import type { RepoRow } from '../../db/rows.js';
import type { ReviewRepository, PullRow } from './repository.js';

const reason = (err: unknown): string =>
  safeDbError(err)?.message ?? (err instanceof Error ? err.message : String(err));

/**
 * Load the unified diff for a PR. Prefers a real `git diff base...head` (it fails on a shallow
 * clone without the merge base); falls back to the stored pr_files patches, and imports the PR's
 * files from GitHub first when none are stored. Never returns an empty diff: with nothing to
 * review it throws, so no agent can approve a PR it has not seen.
 */
export async function loadDiff(
  container: Container,
  repo: ReviewRepository,
  pull: PullRow,
  repoRow: RepoRow,
  runLog: RunLogger,
): Promise<UnifiedDiff> {
  try {
    const diff = await container.git.diff(
      { owner: repoRow.owner, name: repoRow.name },
      pull.base,
      pull.headSha,
    );
    if (diff.files.length > 0) return diff;
    runLog.info('git diff is empty — using the PR files stored from GitHub');
  } catch (err) {
    runLog.info(`git diff failed — using the PR files stored from GitHub (${reason(err).trim()})`);
  }

  let files = await repo.getPrFiles(pull.id);
  if (files.length === 0) {
    runLog.info('No PR files stored yet — importing them from GitHub');
    try {
      await container.pullDetailService.importFromGitHub(pull, repoRow);
    } catch (err) {
      throw new Error(`no diff to review: could not import the PR files from GitHub (${reason(err)})`);
    }
    files = await repo.getPrFiles(pull.id);
  }

  const diff = diffFromPrFiles(files);
  if (diff.files.length === 0) {
    throw new Error('no diff to review: neither git nor GitHub returned any changed lines for this PR');
  }
  return diff;
}

/** Reconstruct a UnifiedDiff from persisted pr_files patches. */
export function diffFromPrFiles(files: { path: string; patch: string | null }[]): UnifiedDiff {
  const parts: string[] = [];
  for (const f of files) {
    if (!f.patch) continue;
    parts.push(`diff --git a/${f.path} b/${f.path}`);
    parts.push(`--- a/${f.path}`);
    parts.push(`+++ b/${f.path}`);
    parts.push(f.patch);
  }
  return parseUnifiedDiff(parts.join('\n'));
}
