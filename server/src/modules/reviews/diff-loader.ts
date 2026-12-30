import type { Container } from '../../platform/container.js';
import type { PrDetail, UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import { safeDbError } from '../../platform/db-error.js';
import type { RunLogger } from '../../platform/run-logger.js';
import type { RepoRow } from '../../db/rows.js';
import type { ReviewRepository, PullRow } from './repository.js';

const reason = (err: unknown): string =>
  safeDbError(err)?.message ?? (err instanceof Error ? err.message : String(err));

export interface LoadedDiff {
  diff: UnifiedDiff;
  /** The PR the diff belongs to; carries GitHub's description and head after an import. */
  pull: PullRow;
  /** The commit this diff shows, or null when that is unknown (stored files may be older). */
  reviewedSha: string | null;
}

/**
 * Load the unified diff for a PR. Prefers a real `git diff base...head` (it fails on a shallow
 * clone without the merge base); falls back to the PR's files on GitHub, and to the stored
 * pr_files only when GitHub can't be reached. Never returns an empty diff: with nothing to
 * review it throws, so no agent can approve a PR it has not seen.
 */
export async function loadDiff(
  container: Container,
  repo: ReviewRepository,
  pull: PullRow,
  repoRow: RepoRow,
  runLog: RunLogger,
): Promise<LoadedDiff> {
  try {
    const diff = await container.git.diff(
      { owner: repoRow.owner, name: repoRow.name },
      pull.base,
      pull.headSha,
    );
    if (diff.files.length > 0) return { diff, pull, reviewedSha: pull.headSha };
    runLog.info('git diff is empty — importing the PR files from GitHub');
  } catch (err) {
    runLog.info(`git diff failed — importing the PR files from GitHub (${reason(err).trim()})`);
  }

  let detail: PrDetail;
  try {
    detail = await container.pullDetailService.importFromGitHub(pull, repoRow);
  } catch (err) {
    const files = await repo.getPrFiles(pull.id);
    if (files.length === 0) {
      throw new Error(`no diff to review: could not import the PR files from GitHub (${reason(err)})`);
    }
    runLog.info(
      `Warning: could not import the PR files from GitHub (${reason(err)}) — reviewing the stored files, ` +
        'which may be older than the PR head; the PR will not be marked as reviewed',
    );
    return { diff: requireChanges(diffFromPrFiles(files)), pull, reviewedSha: null };
  }

  // The answer itself, not the stored rows: files, head and description of one moment.
  return {
    diff: requireChanges(diffFromPrFiles(detail.files)),
    pull: { ...pull, body: detail.body ?? null, headSha: detail.head_sha },
    reviewedSha: detail.head_sha,
  };
}

function requireChanges(diff: UnifiedDiff): UnifiedDiff {
  if (diff.files.length === 0) {
    throw new Error('no diff to review: the PR files hold no changed lines');
  }
  return diff;
}

/** Reconstruct a UnifiedDiff from the per-file patches GitHub returns. */
export function diffFromPrFiles(files: { path: string; patch?: string | null }[]): UnifiedDiff {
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
