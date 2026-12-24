import type { CiInstallation, CiRun, RepoRef } from '@devdigest/shared';
import type { CiInstallationRow, CiRunRow } from '../../db/rows.js';
import { MAX_GITHUB_ERROR_CHARS } from './constants.js';

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Text from GitHub or an artifact as PostgreSQL accepts it: no NUL, no half surrogate pair. */
export const cleanText = (s: string): string =>
  s.replaceAll('\u0000', '').replace(LONE_SURROGATE, '\uFFFD');

export function repoRef(fullName: string): RepoRef {
  const [owner = '', name = ''] = fullName.split('/');
  return { owner, name };
}

export function httpStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** What a response or a log may say about a failed GitHub call. */
export function githubReason(err: unknown): string {
  const status = httpStatus(err);
  const message = cleanText(err instanceof Error ? err.message : String(err)).slice(
    0,
    MAX_GITHUB_ERROR_CHARS,
  );
  return status ? `GitHub answered ${status}: ${message}` : `GitHub request failed: ${message}`;
}

export function toCiInstallation(
  row: CiInstallationRow,
  extra: { outdated: boolean; lastRun?: { status: CiRunRow['status']; ranAt: Date | null } },
): CiInstallation {
  return {
    id: row.id,
    agent_id: row.agentId,
    repo: row.repo,
    target_type: row.targetType,
    installed_at: row.installedAt.toISOString(),
    state: row.state,
    slug: row.slug,
    agent_version: row.agentVersion,
    workflow_version: row.workflowVersion,
    triggers: row.triggers,
    post_as: row.postAs,
    pr_url: row.prUrl,
    outdated: extra.outdated,
    last_run: extra.lastRun
      ? { status: extra.lastRun.status, ran_at: extra.lastRun.ranAt?.toISOString() ?? null }
      : null,
  };
}

/** `repoId` comes from the imported PR, so it is null when the PR is not imported (AC-068). */
export function toCiRun(row: CiRunRow, repoId: string | null): CiRun {
  return {
    id: row.id,
    ci_installation_id: row.ciInstallationId,
    repo: row.repo,
    repo_id: repoId,
    pr_number: row.prNumber,
    head_sha: row.headSha,
    agent_id: row.agentId,
    agent: row.agentName,
    status: row.status,
    verdict: row.verdict,
    failure_reason: row.failureReason,
    findings_count: row.findingsCount,
    critical: row.critical,
    warning: row.warning,
    suggestion: row.suggestion,
    blockers: row.blockers,
    cost_usd: row.costUsd,
    duration_s: row.durationMs === null ? null : row.durationMs / 1000,
    ran_at: row.ranAt?.toISOString() ?? null,
    github_url: row.githubUrl,
    source: 'ci',
  };
}
