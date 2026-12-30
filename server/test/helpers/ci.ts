import { strToU8, zipSync } from 'fflate';
import type { GitHubWorkflowJob, GitHubWorkflowRun, SecretsProvider } from '@devdigest/shared';
import type { MockGitHubClient } from '../../src/adapters/mocks.js';

/**
 * GitHub-side fixtures of an exported review workflow (SPEC-06). The names below
 * are the protocol between the workflow, the runner and the sync, so they are
 * written out here instead of imported from the code under test.
 */

export const HEAD_SHA = 'a'.repeat(40);
export const RESULT_FILE = 'devdigest-result.json';
export const UPLOAD_STEP = 'Upload DevDigest result';

export const jobName = (slug: string): string => `DevDigest review (${slug})`;
export const artifactName = (slug: string, attempt: number): string =>
  `devdigest-result-${slug}-${attempt}`;
export const manifestKey = (repo: string, slug: string): string =>
  `${repo}:.devdigest/agents/${slug}.yaml`;

/** Sentinel secrets (NFR-01): they must never show up outside the secrets provider. */
export const SENTINEL_GITHUB_TOKEN = 'ghp_SENTINEL_github_token_0000000000';
export const SENTINEL_MODEL_KEY = 'sk-or-SENTINEL-model-key-000000000000';

export const sentinelSecrets: SecretsProvider = {
  async get(key) {
    if (key === 'GITHUB_TOKEN') return SENTINEL_GITHUB_TOKEN;
    if (key === 'OPENROUTER_API_KEY') return SENTINEL_MODEL_KEY;
    return undefined;
  },
};

export function ciRun(repo: string, over: Partial<GitHubWorkflowRun> & { id: number }): GitHubWorkflowRun {
  return {
    attempt: 1,
    path: '.github/workflows/devdigest-review.yml',
    event: 'pull_request',
    status: 'completed',
    headSha: HEAD_SHA,
    headBranch: 'feat/limiter',
    headRepo: repo,
    pullNumbers: [7],
    createdAt: '2026-12-01T09:59:00Z',
    ...over,
  };
}

export interface JobSpec {
  slug: string;
  /** Default 'completed'. */
  status?: string;
  /** Default 'success' for a completed job, null otherwise. */
  conclusion?: string | null;
  attempt?: number;
  startedAt?: string | null;
  completedAt?: string | null;
  htmlUrl?: string;
  /** Conclusion of the upload step; `false` = the job has no such step. */
  upload?: string | false;
  /** Overrides of the uploaded result; `false` = no artifact. Default: a result for a completed success. */
  result?: Record<string, unknown> | false;
  /** Zip bytes to upload instead of a generated result. */
  zip?: Uint8Array;
  artifact?: { sizeBytes?: number; expired?: boolean; gone?: boolean };
}

/** A result that matches the run, the job and the repository it belongs to. */
export function ciResult(
  run: GitHubWorkflowRun,
  slug: string,
  attempt: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    agent: slug,
    agent_slug: slug,
    repo: run.headRepo,
    pr_number: 7,
    head_sha: run.headSha,
    workflow_run_id: run.id,
    run_attempt: attempt,
    verdict: 'comment',
    findings_count: 3,
    critical: 1,
    warning: 2,
    suggestion: 0,
    blockers: 1,
    model: 'deepseek/deepseek-v4-flash',
    tokens_in: 1200,
    tokens_out: 300,
    cost_usd: 0.0042,
    duration_ms: 45_000,
    version: '1.0.0',
    ...over,
  };
}

export const zipOf = (files: Record<string, Uint8Array | string>): Uint8Array =>
  zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, body]) => [
        name,
        typeof body === 'string' ? strToU8(body) : body,
      ]),
    ),
  );

export const resultZip = (result: unknown): Uint8Array =>
  zipOf({ [RESULT_FILE]: JSON.stringify(result) });

let nextId = 10_000;

/**
 * Put one workflow run with its jobs and artifacts on the mocked GitHub. A run
 * published again (same id) replaces the old listing entry and adds the jobs and
 * artifacts of the new call, as a re-run does. Runs stay newest first.
 */
export function publishRun(
  gh: MockGitHubClient,
  repo: string,
  run: GitHubWorkflowRun,
  jobs: JobSpec[],
): void {
  const ci = gh.ci;
  ci.runs ??= {};
  ci.jobs ??= {};
  ci.artifacts ??= {};
  ci.artifactBytes ??= {};

  const listed = ci.runs[repo] ?? [];
  ci.runs[repo] = listed.some((r) => r.id === run.id)
    ? listed.map((r) => (r.id === run.id ? run : r))
    : [run, ...listed];

  for (const spec of jobs) {
    const attempt = spec.attempt ?? run.attempt;
    const status = spec.status ?? 'completed';
    const done = status === 'completed';
    const conclusion = spec.conclusion !== undefined ? spec.conclusion : done ? 'success' : null;
    const upload = spec.upload ?? (done ? 'success' : false);
    const job: GitHubWorkflowJob = {
      id: nextId++,
      runId: run.id,
      attempt,
      name: jobName(spec.slug),
      status,
      conclusion,
      startedAt:
        spec.startedAt !== undefined ? spec.startedAt : `2026-12-01T10:0${attempt}:00Z`,
      completedAt:
        spec.completedAt !== undefined
          ? spec.completedAt
          : done
            ? `2026-12-01T10:0${attempt}:45Z`
            : null,
      htmlUrl: spec.htmlUrl ?? `https://github.com/${repo}/actions/runs/${run.id}/job/${nextId}`,
      steps: upload === false ? [] : [{ name: UPLOAD_STEP, conclusion: upload }],
    };
    const others = (ci.jobs[run.id] ?? []).filter(
      (j) => !(j.name === job.name && j.attempt === attempt),
    );
    ci.jobs[run.id] = [...others, job];

    const uploads =
      spec.zip !== undefined ||
      (spec.result !== false && (spec.result !== undefined || conclusion === 'success'));
    if (!done || !uploads) continue;
    const id = nextId++;
    const bytes = spec.zip ?? resultZip(ciResult(run, spec.slug, attempt, spec.result || {}));
    const name = artifactName(spec.slug, attempt);
    ci.artifacts[run.id] = [
      ...(ci.artifacts[run.id] ?? []).filter((a) => a.name !== name),
      {
        id,
        name,
        sizeBytes: spec.artifact?.sizeBytes ?? bytes.byteLength,
        expired: spec.artifact?.expired ?? false,
      },
    ];
    if (!spec.artifact?.gone) ci.artifactBytes[id] = bytes;
  }
}
