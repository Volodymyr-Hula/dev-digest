/**
 * Reads CI results from GitHub. Nothing is pushed to the API: everything here is
 * pulled, and a result is stored only when it matches GitHub's own data.
 */
import type {
  CiResultArtifact,
  CiSyncResult,
  GitHubArtifact,
  GitHubClient,
  GitHubWorkflowJob,
  GitHubWorkflowRun,
  RepoRef,
} from '@devdigest/shared';
import { safeDbError } from '../../platform/db-error.js';
import { AppError } from '../../platform/errors.js';
import {
  MAX_ARTIFACT_BYTES,
  MAX_RUN_PAGES,
  MAX_SETTLED_RUNS,
  REASON_AGENT_DELETED,
  REASON_INVALID,
  REASON_UNAVAILABLE,
  RUNS_PAGE_SIZE,
  UPLOAD_STEP_NAME,
  WORKFLOW_FILE,
  WORKFLOW_PATH,
  artifactName,
  jobName,
  manifestPath,
} from './constants.js';
import { cleanText, githubReason, httpStatus, repoRef } from './helpers.js';
import type { CiRepository, InstallationWithAgent, NewCiRun } from './repository.js';
import type { CiLogger } from './types.js';
import { parseResultZip, verify, type RunFacts } from './verify.js';

export interface CiSyncDeps {
  repo: CiRepository;
  github: () => Promise<GitHubClient>;
}

/** What a job needs from its run; a stored `running` row can stand in for a listed run. */
type RunInfo = Pick<
  GitHubWorkflowRun,
  'id' | 'attempt' | 'headSha' | 'headBranch' | 'pullNumbers' | 'createdAt'
> & { status?: string };

interface RepoContext {
  workspaceId: string;
  repo: string;
  ref: RepoRef;
  github: GitHubClient;
  installed: InstallationWithAgent[];
  tally: Tally;
}

interface Tally {
  stored: number;
  rejected: { repo: string; run: number; attempt: number; agent: string; reason: string }[];
}

type Outcome = { result: CiResultArtifact } | { reason: string };

/** A failed run as the sync log names it (NFR-09). */
const rejection = (
  row: Pick<NewCiRun, 'repo' | 'workflowRunId' | 'runAttempt' | 'agentSlug'>,
  reason: string,
): Tally['rejected'][number] => ({
  repo: row.repo,
  run: row.workflowRunId,
  attempt: row.runAttempt,
  agent: row.agentSlug,
  reason,
});

const runKey = (id: number, attempt: number): string => `${id}:${attempt}`;

export class CiSyncService {
  private readonly running = new Map<string, Promise<CiSyncResult>>();

  constructor(private readonly deps: CiSyncDeps) {}

  /** A request during a running sync gets that sync's outcome (AC-072). */
  sync(workspaceId: string, logger?: CiLogger): Promise<CiSyncResult> {
    let current = this.running.get(workspaceId);
    if (!current) {
      current = this.run(workspaceId, logger).finally(() => this.running.delete(workspaceId));
      this.running.set(workspaceId, current);
    }
    return current;
  }

  private async run(workspaceId: string, logger?: CiLogger): Promise<CiSyncResult> {
    const orphaned = await this.deps.repo.failOrphanedRuns(workspaceId, REASON_AGENT_DELETED);
    const byRepo = new Map<string, InstallationWithAgent[]>();
    for (const i of await this.deps.repo.listInstallations(workspaceId)) {
      byRepo.set(i.repo, [...(byRepo.get(i.repo) ?? []), i]);
    }
    const tally: Tally = {
      stored: 0,
      rejected: orphaned.map((row) => rejection(row, REASON_AGENT_DELETED)),
    };
    const failed: CiSyncResult['failed'] = [];
    // One after another: parallel reads trip GitHub's secondary rate limits.
    for (const [repo, installed] of byRepo) {
      try {
        const github = await this.deps.github();
        const ref = repoRef(repo);
        await this.syncRepo({ workspaceId, repo, ref, github, installed, tally });
      } catch (err) {
        const reason =
          safeDbError(err)?.message ?? (err instanceof AppError ? err.message : githubReason(err));
        failed.push({ repo, reason });
      }
    }
    logger?.info(
      {
        repos_read: byRepo.size - failed.length,
        runs_stored: tally.stored,
        rejected: tally.rejected,
        failed,
      },
      'ci sync',
    );
    return { runs_stored: tally.stored, failed };
  }

  private async syncRepo(ctx: RepoContext): Promise<void> {
    await this.activate(ctx);
    const known = new Set(ctx.installed.flatMap((i) => i.settledRuns));
    const listed = await this.listRuns(ctx, known);
    const settled: string[] = [];
    const read = new Set<number>();
    try {
      // Oldest first: after a failure the unread runs are the newer ones, which are listed again.
      for (const run of [...listed].reverse()) {
        const key = runKey(run.id, run.attempt);
        if (known.has(key)) continue;
        if (!isOurRun(run, ctx.repo)) {
          settled.push(key);
          continue;
        }
        read.add(run.id);
        if (await this.processRun(ctx, run)) settled.push(key);
      }
      await this.refreshRunning(ctx, read, settled);
    } finally {
      if (settled.length > 0) {
        for (const i of ctx.installed) {
          const merged = [...new Set([...i.settledRuns, ...settled])].slice(-MAX_SETTLED_RUNS);
          await this.deps.repo.setSettledRuns(ctx.workspaceId, i.id, merged);
        }
      }
    }
  }

  /** A pending installation is active once its manifest is on the default branch (AC-070). */
  private async activate({ workspaceId, ref, github, installed }: RepoContext): Promise<void> {
    const pending = installed.filter((i) => i.state === 'pending');
    if (pending.length === 0) return;
    const branch = await github.getDefaultBranch(ref);
    for (const i of pending) {
      if ((await github.getFileText(ref, manifestPath(i.slug), branch)) !== null) {
        await this.deps.repo.setActive(workspaceId, i.id);
      }
    }
  }

  /** The first sync reads one page; later ones page until they reach a settled run (NFR-04). */
  private async listRuns(ctx: RepoContext, known: Set<string>): Promise<GitHubWorkflowRun[]> {
    const runs = new Map<number, GitHubWorkflowRun>();
    const pages = known.size === 0 ? 1 : MAX_RUN_PAGES;
    for (let page = 1; page <= pages; page++) {
      const batch = await ctx.github.listWorkflowRuns(ctx.ref, WORKFLOW_FILE, {
        page,
        perPage: RUNS_PAGE_SIZE,
      });
      for (const run of batch) runs.set(run.id, run);
      if (batch.length < RUNS_PAGE_SIZE) break;
      if (batch.some((r) => known.has(runKey(r.id, r.attempt)))) break;
    }
    return [...runs.values()];
  }

  /** Stored `running` rows whose run was not read above, e.g. one that left the listing. */
  private async refreshRunning(
    ctx: RepoContext,
    read: Set<number>,
    settled: string[],
  ): Promise<void> {
    const ids = new Set(ctx.installed.map((i) => i.id));
    const rows = (await this.deps.repo.runningRuns(ctx.workspaceId, ctx.repo)).filter(
      // A deleted agent's row is never read again (EC-08).
      (r) => r.ciInstallationId !== null && ids.has(r.ciInstallationId),
    );
    for (const row of rows) {
      if (read.has(row.workflowRunId)) continue;
      read.add(row.workflowRunId);
      const run: RunInfo = {
        id: row.workflowRunId,
        attempt: row.runAttempt,
        headSha: row.headSha ?? '',
        headBranch: null,
        pullNumbers: row.prNumber === null ? [] : [row.prNumber],
        createdAt: (row.ranAt ?? new Date()).toISOString(),
      };
      try {
        if (await this.processRun(ctx, run)) settled.push(runKey(run.id, run.attempt));
      } catch (err) {
        if (httpStatus(err) !== 404) throw err;
        // The run was deleted on GitHub: no result can arrive any more.
        await this.deps.repo.failRunningRun(ctx.workspaceId, row.id, REASON_UNAVAILABLE);
        ctx.tally.rejected.push(rejection(row, REASON_UNAVAILABLE));
      }
    }
  }

  /** Stores the jobs of installed agents, all attempts; true when the run needs no further read. */
  private async processRun(ctx: RepoContext, run: RunInfo): Promise<boolean> {
    const { workspaceId, repo, ref, github } = ctx;
    const jobs = await github.listWorkflowJobs(ref, run.id);
    const stored = await this.deps.repo.storedJobs(workspaceId, repo, run.id);
    let artifacts: GitHubArtifact[] | undefined;
    let pulls: number[] | undefined;

    for (const job of jobs) {
      const installation = ctx.installed.find((i) => jobName(i.slug) === job.name);
      if (!installation) continue;
      const key = { workflowRunId: run.id, runAttempt: job.attempt, agentSlug: installation.slug };
      const existing = stored.find(
        (s) => s.runAttempt === job.attempt && s.agentSlug === installation.slug,
      );
      if (existing && existing.status !== 'running') continue;
      if (job.status === 'completed' && (job.conclusion === 'skipped' || isCarriedOver(job, jobs))) {
        await this.deps.repo.deleteRunningRun(workspaceId, repo, key);
        continue;
      }

      let outcome: Outcome | null = null;
      if (job.status === 'completed') {
        pulls ??= await this.pullNumbers(ctx, run);
        artifacts ??= await github.listRunArtifacts(ref, run.id);
        outcome = await this.outcome(ctx, job, artifacts, {
          repo,
          pullNumbers: pulls,
          headSha: run.headSha,
          runId: run.id,
          attempt: job.attempt,
          slug: installation.slug,
        });
        if (!outcome) {
          await this.deps.repo.deleteRunningRun(workspaceId, repo, key);
          continue;
        }
      } else {
        if (existing) continue;
        pulls ??= await this.pullNumbers(ctx, run);
      }

      const result = outcome && 'result' in outcome ? outcome.result : null;
      const prNumber = result?.pr_number ?? pulls[0] ?? null;
      const row: NewCiRun = {
        ...key,
        workspaceId,
        repo,
        ciInstallationId: installation.id,
        agentId: installation.agentId,
        agentName: installation.agentName,
        prId:
          prNumber === null ? null : await this.deps.repo.findPullId(workspaceId, repo, prNumber),
        prNumber,
        headSha: cleanText(run.headSha),
        ranAt: new Date(job.startedAt ?? run.createdAt),
        githubUrl: job.htmlUrl === null ? null : cleanText(job.htmlUrl),
        status: 'running',
        source: 'ci',
      };
      if (!outcome) {
        if (await this.deps.repo.addRunningRun(row)) ctx.tally.stored++;
        continue;
      }
      await this.storeFinal(ctx, row, outcome);
    }

    return (
      (run.status === undefined ? jobs.length > 0 : run.status === 'completed') &&
      jobs.every((j) => j.status === 'completed')
    );
  }

  private async storeFinal(ctx: RepoContext, row: NewCiRun, outcome: Outcome): Promise<void> {
    if ('reason' in outcome) {
      const reason = cleanText(outcome.reason);
      const values: NewCiRun = { ...row, status: 'failed', failureReason: reason };
      if (await this.deps.repo.storeFinalRun(values, null)) {
        ctx.tally.stored++;
        ctx.tally.rejected.push(rejection(row, reason));
      }
      return;
    }
    const r = outcome.result;
    const written = await this.deps.repo.storeFinalRun(
      {
        ...row,
        status: r.findings_count === 0 ? 'no_findings' : 'succeeded',
        verdict: r.verdict,
        failureReason: null,
        findingsCount: r.findings_count,
        critical: r.critical,
        warning: r.warning,
        suggestion: r.suggestion,
        blockers: r.blockers,
        costUsd: r.cost_usd,
        durationMs: r.duration_ms,
      },
      {
        workspaceId: ctx.workspaceId,
        agentId: row.agentId,
        prId: row.prId,
        ranAt: row.ranAt ?? undefined,
        provider: 'openrouter',
        model: cleanText(r.model),
        durationMs: r.duration_ms,
        tokensIn: r.tokens_in,
        tokensOut: r.tokens_out,
        costUsd: r.cost_usd,
        status: 'done',
        source: 'ci',
        kind: 'review',
        findingsCount: r.findings_count,
        blockers: r.blockers,
      },
    );
    if (written) ctx.tally.stored++;
  }

  /** The PRs of a run. GitHub may list none for a closed or merged one: then ask by branch. */
  private async pullNumbers({ ref, github }: RepoContext, run: RunInfo): Promise<number[]> {
    if (run.pullNumbers.length > 0) return run.pullNumbers;
    if (!run.headBranch) return [];
    const pulls = await github.listPullsForBranch(ref, run.headBranch);
    const sameHead = pulls.filter((p) => p.head_sha === run.headSha);
    return (sameHead.length > 0 ? sameHead : pulls).map((p) => p.number);
  }

  /** What to store for a completed job; null = nothing (it never got to a review). */
  private async outcome(
    { ref, github }: RepoContext,
    job: GitHubWorkflowJob,
    artifacts: GitHubArtifact[],
    facts: RunFacts,
  ): Promise<Outcome | null> {
    const conclusion = job.conclusion ?? 'failure';
    const artifact = artifacts.find((a) => a.name === artifactName(facts.slug, job.attempt));
    if (!artifact) {
      if (conclusion !== 'success') return { reason: conclusion };
      // Without a successful upload step the review did not run (setup PR).
      const uploaded = job.steps.some(
        (s) => s.name === UPLOAD_STEP_NAME && s.conclusion === 'success',
      );
      return uploaded ? { reason: REASON_UNAVAILABLE } : null;
    }
    if (artifact.expired) return { reason: REASON_UNAVAILABLE };
    if (artifact.sizeBytes > MAX_ARTIFACT_BYTES) return { reason: REASON_INVALID };
    const download = await github.downloadArtifact(ref, artifact.id, {
      maxBytes: MAX_ARTIFACT_BYTES,
    });
    if (!download.ok) {
      return { reason: download.reason === 'gone' ? REASON_UNAVAILABLE : REASON_INVALID };
    }
    const result = parseResultZip(download.bytes);
    if (!result) return { reason: REASON_INVALID };
    const rejected = verify(result, facts);
    if (rejected) return { reason: rejected };
    // The runner writes the result before posting: a job that failed without a
    // blocking verdict did not deliver the review (AC-066).
    if (conclusion !== 'success' && result.verdict !== 'request_changes') {
      return { reason: conclusion };
    }
    return { result };
  }
}

/**
 * "Re-run failed jobs" may list a job that was not run again under the new attempt
 * as well. It keeps the times of its first execution and has no artifact of its own.
 */
function isCarriedOver(job: GitHubWorkflowJob, jobs: readonly GitHubWorkflowJob[]): boolean {
  return jobs.some(
    (j) =>
      j.name === job.name &&
      j.attempt < job.attempt &&
      j.startedAt !== null &&
      j.startedAt === job.startedAt &&
      j.completedAt === job.completedAt,
  );
}

/** Only our workflow, on `pull_request`, from a branch of the repository itself (AC-062). */
function isOurRun(run: GitHubWorkflowRun, repo: string): boolean {
  return (
    run.path.split('@')[0] === WORKFLOW_PATH &&
    run.event === 'pull_request' &&
    run.headRepo?.toLowerCase() === repo.toLowerCase()
  );
}
