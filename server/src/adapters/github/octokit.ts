import { Octokit } from 'octokit';
import type {
  GitHubClient,
  RepoRef,
  PrMeta,
  PrDetail,
  PrStatus,
  GitHubReviewPayload,
  CreateReviewCommentInput,
  PrReviewComment,
  OpenPrPayload,
  CommitFilesPayload,
  IssueMeta,
  PathPull,
  PathPulls,
  GitHubWorkflowRun,
  GitHubWorkflowJob,
  GitHubArtifact,
  ArtifactDownload,
} from '@devdigest/shared';
import { withRetry, withTimeout } from '../../platform/resilience.js';

const TIMEOUT = 30_000;
const COMMIT_TIMEOUT = 120_000;

function hasStatus(err: unknown, ...statuses: number[]): boolean {
  const status = (err as { status?: number } | null)?.status;
  return status !== undefined && statuses.includes(status);
}

/** Read a body, stopping as soon as it passes `maxBytes` (declared sizes are not trusted). */
async function readCapped(res: Response, maxBytes: number): Promise<ArtifactDownload> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false, reason: 'too_large' };
    }
    chunks.push(value);
  }
  return { ok: true, bytes: new Uint8Array(Buffer.concat(chunks, total)) };
}

function mapStatus(state: string, merged: boolean | undefined): PrStatus {
  if (merged) return 'merged';
  if (state === 'closed') return 'closed';
  return 'open';
}

/**
 * GitHubClient over Octokit REST — thin. PAT auth (fine-grained).
 * Reads PR list/detail/files/commits/issue and Actions runs/jobs/artifacts;
 * posts reviews; commits files; opens PRs.
 */
export class OctokitGitHubClient implements GitHubClient {
  private octokit: Octokit;

  constructor(token: string) {
    this.octokit = new Octokit({ auth: token });
  }

  async listPullRequests(repo: RepoRef): Promise<PrMeta[]> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          // Fetch open + recently merged/closed (most-recently-updated first) so
          // the list shows which PRs are merged vs still open — not just open.
          const res = await this.octokit.rest.pulls.list({
            owner: repo.owner,
            repo: repo.name,
            state: 'all',
            sort: 'updated',
            direction: 'desc',
            per_page: 50,
          });
          return res.data.map((pr) => ({
            number: pr.number,
            title: pr.title,
            author: pr.user?.login ?? 'unknown',
            branch: pr.head.ref,
            base: pr.base.ref,
            head_sha: pr.head.sha,
            additions: 0,
            deletions: 0,
            files_count: 0, // not present on the list payload; populated by getPullRequest
            status: mapStatus(pr.state, Boolean(pr.merged_at)) as PrStatus,
            opened_at: pr.created_at,
            updated_at: pr.updated_at,
          }));
        })(),
        TIMEOUT,
      ),
    );
  }

  async getPullRequest(repo: RepoRef, n: number): Promise<PrDetail> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const { data: pr } = await this.octokit.rest.pulls.get({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
          });
          const { data: files } = await this.octokit.rest.pulls.listFiles({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          const { data: commits } = await this.octokit.rest.pulls.listCommits({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          const linkedIssue = await this.resolveLinkedIssue(repo, pr.body ?? '');
          return {
            number: pr.number,
            title: pr.title,
            author: pr.user?.login ?? 'unknown',
            branch: pr.head.ref,
            base: pr.base.ref,
            head_sha: pr.head.sha,
            additions: pr.additions,
            deletions: pr.deletions,
            files_count: pr.changed_files,
            status: mapStatus(pr.state, Boolean(pr.merged_at)) as PrStatus,
            opened_at: pr.created_at,
            updated_at: pr.updated_at,
            body: pr.body,
            files: files.map((f) => ({
              path: f.filename,
              additions: f.additions,
              deletions: f.deletions,
              patch: f.patch,
            })),
            commits: commits.map((c) => ({
              sha: c.sha,
              message: c.commit.message,
              author: c.commit.author?.name ?? c.author?.login ?? 'unknown',
              committed_at: c.commit.author?.date,
            })),
            linked_issue: linkedIssue,
          };
        })(),
        TIMEOUT,
      ),
    );
  }

  /** linked issue via regex on PR body (#123 / closes #123). */
  private async resolveLinkedIssue(repo: RepoRef, body: string): Promise<IssueMeta | undefined> {
    const m = body.match(/(?:closes|fixes|resolves)?\s*#(\d+)/i);
    if (!m?.[1]) return undefined;
    try {
      return await this.getIssue(repo, Number(m[1]));
    } catch {
      return undefined;
    }
  }

  async postReview(
    repo: RepoRef,
    n: number,
    review: GitHubReviewPayload,
  ): Promise<{ id: string }> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.createReview({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            body: review.body,
            event: review.event,
            comments: review.comments?.map((c) => ({
              path: c.path,
              line: c.line,
              body: c.body,
            })),
          });
          return { id: String(res.data.id) };
        })(),
        TIMEOUT,
      ),
    );
  }

  /** Shape an Octokit review-comment payload into our DTO. */
  private mapReviewComment(c: {
    id: number;
    path: string;
    line?: number | null;
    original_line?: number | null;
    side?: string | null;
    body: string;
    user: { login: string } | null;
    created_at: string;
    html_url: string;
    in_reply_to_id?: number;
  }): PrReviewComment {
    return {
      id: c.id,
      path: c.path,
      line: c.line ?? null,
      original_line: c.original_line ?? null,
      side: c.side === 'LEFT' ? 'LEFT' : 'RIGHT',
      body: c.body,
      user: c.user?.login ?? 'unknown',
      created_at: c.created_at,
      html_url: c.html_url,
      in_reply_to_id: c.in_reply_to_id ?? null,
      // GitHub drops `line` when the comment can no longer be placed on the diff.
      is_outdated: c.line == null,
    };
  }

  async listReviewComments(repo: RepoRef, n: number): Promise<PrReviewComment[]> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.listReviewComments({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          return res.data.map((c) => this.mapReviewComment(c));
        })(),
        TIMEOUT,
      ),
    );
  }

  async createReviewComment(
    repo: RepoRef,
    n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          if (input.inReplyTo != null) {
            const res = await this.octokit.rest.pulls.createReplyForReviewComment({
              owner: repo.owner,
              repo: repo.name,
              pull_number: n,
              comment_id: input.inReplyTo,
              body: input.body,
            });
            return this.mapReviewComment(res.data);
          }
          const res = await this.octokit.rest.pulls.createReviewComment({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            commit_id: input.commitId,
            path: input.path,
            line: input.line,
            side: input.side ?? 'RIGHT',
            body: input.body,
          });
          return this.mapReviewComment(res.data);
        })(),
        TIMEOUT,
      ),
    );
  }

  async openPullRequest(repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.create({
            owner: repo.owner,
            repo: repo.name,
            title: payload.title,
            head: payload.head,
            base: payload.base,
            body: payload.body,
          });
          return { url: res.data.html_url };
        })(),
        TIMEOUT,
      ),
    );
  }

  async commitFiles(
    repo: RepoRef,
    payload: CommitFilesPayload,
  ): Promise<{ branch: string }> {
    const owner = repo.owner;
    const name = repo.name;
    const g = this.octokit.rest.git;
    const fromBase = payload.startFrom === 'base';

    const { sha, branchExists } = await withRetry(() =>
      withTimeout(
        (async () => {
          let branchSha: string | null = null;
          try {
            const ref = await g.getRef({ owner, repo: name, ref: `heads/${payload.branch}` });
            branchSha = ref.data.object.sha;
          } catch (err) {
            if (!hasStatus(err, 404)) throw err;
          }

          let parentSha = fromBase ? null : branchSha;
          if (parentSha === null) {
            const baseRef = await g.getRef({ owner, repo: name, ref: `heads/${payload.base}` });
            parentSha = baseRef.data.object.sha;
          }

          // New tree layered on the parent's tree (so unrelated files are kept).
          const parentCommit = await g.getCommit({ owner, repo: name, commit_sha: parentSha });
          const tree = await g.createTree({
            owner,
            repo: name,
            base_tree: parentCommit.data.tree.sha,
            tree: payload.files.map((f) => ({
              path: f.path,
              mode: '100644',
              type: 'blob',
              content: f.contents,
            })),
          });

          const commit = await g.createCommit({
            owner,
            repo: name,
            message: payload.message,
            tree: tree.data.sha,
            parents: [parentSha],
          });
          return { sha: commit.data.sha, branchExists: branchSha !== null };
        })(),
        COMMIT_TIMEOUT,
      ),
    );

    // Outside withRetry: a repeated attempt would add a second commit to the branch.
    await withTimeout<unknown>(
      branchExists
        ? g.updateRef({
            owner,
            repo: name,
            ref: `heads/${payload.branch}`,
            sha,
            force: fromBase,
          })
        : g.createRef({ owner, repo: name, ref: `refs/heads/${payload.branch}`, sha }),
      COMMIT_TIMEOUT,
    );
    return { branch: payload.branch };
  }

  async findOpenPr(repo: RepoRef, branch: string): Promise<{ url: string } | null> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.list({
            owner: repo.owner,
            repo: repo.name,
            state: 'open',
            head: `${repo.owner}:${branch}`,
            per_page: 1,
          });
          const pr = res.data[0];
          return pr ? { url: pr.html_url } : null;
        })(),
        TIMEOUT,
      ),
    );
  }

  async getDefaultBranch(repo: RepoRef): Promise<string> {
    const res = await withRetry(() =>
      withTimeout(this.octokit.rest.repos.get({ owner: repo.owner, repo: repo.name }), TIMEOUT),
    );
    return res.data.default_branch;
  }

  async getFileText(repo: RepoRef, path: string, ref: string): Promise<string | null> {
    try {
      const { data } = await withRetry(() =>
        withTimeout(
          this.octokit.rest.repos.getContent({ owner: repo.owner, repo: repo.name, path, ref }),
          TIMEOUT,
        ),
      );
      // Directories, symlinks and files over 1 MB (encoding "none") carry no text here.
      if (Array.isArray(data) || data.type !== 'file' || data.encoding !== 'base64') {
        throw new Error(`Not a readable file: ${path}`);
      }
      return Buffer.from(data.content, 'base64').toString('utf8');
    } catch (err) {
      if (hasStatus(err, 404)) return null;
      throw err;
    }
  }

  async listWorkflowRuns(
    repo: RepoRef,
    workflowFile: string,
    opts: { page: number; perPage: number },
  ): Promise<GitHubWorkflowRun[]> {
    try {
      const res = await withRetry(() =>
        withTimeout(
          this.octokit.rest.actions.listWorkflowRuns({
            owner: repo.owner,
            repo: repo.name,
            workflow_id: workflowFile,
            event: 'pull_request',
            page: opts.page,
            per_page: opts.perPage,
          }),
          TIMEOUT,
        ),
      );
      return res.data.workflow_runs.map((r) => ({
        id: r.id,
        attempt: r.run_attempt ?? 1,
        path: r.path,
        event: r.event,
        status: r.status ?? '',
        headSha: r.head_sha,
        headBranch: r.head_branch,
        headRepo: r.head_repository?.full_name ?? null,
        pullNumbers: (r.pull_requests ?? []).map((p) => p.number),
        createdAt: r.created_at,
      }));
    } catch (err) {
      if (hasStatus(err, 404)) return [];
      throw err;
    }
  }

  async listWorkflowJobs(repo: RepoRef, runId: number): Promise<GitHubWorkflowJob[]> {
    const jobs = await withRetry(() =>
      withTimeout(
        this.octokit.paginate(this.octokit.rest.actions.listJobsForWorkflowRun, {
          owner: repo.owner,
          repo: repo.name,
          run_id: runId,
          filter: 'all',
          per_page: 100,
        }),
        TIMEOUT,
      ),
    );
    return jobs.map((j) => ({
      id: j.id,
      runId: j.run_id,
      attempt: j.run_attempt ?? 1,
      name: j.name,
      status: j.status,
      conclusion: j.conclusion,
      startedAt: j.started_at,
      completedAt: j.completed_at,
      htmlUrl: j.html_url,
      steps: (j.steps ?? []).map((s) => ({ name: s.name, conclusion: s.conclusion })),
    }));
  }

  async listRunArtifacts(repo: RepoRef, runId: number): Promise<GitHubArtifact[]> {
    const artifacts = await withRetry(() =>
      withTimeout(
        this.octokit.paginate(this.octokit.rest.actions.listWorkflowRunArtifacts, {
          owner: repo.owner,
          repo: repo.name,
          run_id: runId,
          per_page: 100,
        }),
        TIMEOUT,
      ),
    );
    return artifacts.map((a) => ({
      id: a.id,
      name: a.name,
      sizeBytes: a.size_in_bytes,
      expired: a.expired,
    }));
  }

  async downloadArtifact(
    repo: RepoRef,
    artifactId: number,
    opts: { maxBytes: number },
  ): Promise<ArtifactDownload> {
    try {
      return await withRetry(() =>
        withTimeout(this.fetchArtifact(repo, artifactId, opts.maxBytes), TIMEOUT),
      );
    } catch (err) {
      if (hasStatus(err, 404, 410)) return { ok: false, reason: 'gone' };
      throw err;
    }
  }

  private async fetchArtifact(
    repo: RepoRef,
    artifactId: number,
    maxBytes: number,
  ): Promise<ArtifactDownload> {
    const redirect = await this.octokit.rest.actions.downloadArtifact({
      owner: repo.owner,
      repo: repo.name,
      artifact_id: artifactId,
      archive_format: 'zip',
      request: { redirect: 'manual' },
    });
    const { location } = redirect.headers;
    if (!location || !URL.canParse(location) || new URL(location).protocol !== 'https:') {
      throw new Error('GitHub did not answer with an https artifact location');
    }

    // Plain fetch: the signed URL is on another host and must not get the token.
    const res = await fetch(location, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!res.ok) {
      await res.body?.cancel();
      // The message leaves the signed URL out.
      throw Object.assign(new Error(`Artifact download failed with status ${res.status}`), {
        status: res.status,
      });
    }
    return readCapped(res, maxBytes);
  }

  async listPullsForBranch(
    repo: RepoRef,
    branch: string,
  ): Promise<{ number: number; head_sha: string }[]> {
    const res = await withRetry(() =>
      withTimeout(
        this.octokit.rest.pulls.list({
          owner: repo.owner,
          repo: repo.name,
          state: 'all',
          head: `${repo.owner}:${branch}`,
          per_page: 100,
        }),
        TIMEOUT,
      ),
    );
    const fullName = `${repo.owner}/${repo.name}`.toLowerCase();
    return res.data
      .filter((pr) => pr.head.repo?.full_name.toLowerCase() === fullName)
      .map((pr) => ({ number: pr.number, head_sha: pr.head.sha }));
  }

  async getIssue(repo: RepoRef, n: number): Promise<IssueMeta> {
    const res = await withRetry(() =>
      withTimeout(
        this.octokit.rest.issues.get({ owner: repo.owner, repo: repo.name, issue_number: n }),
        TIMEOUT,
      ),
    );
    return {
      number: res.data.number,
      title: res.data.title,
      body: res.data.body,
      state: res.data.state,
      // The issues endpoint also answers for PR numbers; only those carry `pull_request`.
      is_pull_request: !!res.data.pull_request,
    };
  }

  /**
   * Raw transport: `commits?path=` per path, then `commits/{sha}/pulls` once per
   * distinct sha (memoised within this call). No domain filtering. HTTP errors
   * propagate with their `status` for the caller to classify.
   */
  async listPullsTouchingPaths(
    repo: RepoRef,
    paths: string[],
    opts: { commitsPerPath: number },
  ): Promise<PathPulls[]> {
    const pullsBySha = new Map<string, Promise<PathPull[]>>();
    const pullsForSha = (sha: string): Promise<PathPull[]> => {
      let p = pullsBySha.get(sha);
      if (!p) {
        p = withRetry(() =>
          withTimeout(
            this.octokit.rest.repos
              .listPullRequestsAssociatedWithCommit({
                owner: repo.owner,
                repo: repo.name,
                commit_sha: sha,
              })
              .then((res) =>
                res.data.map((pr) => ({
                  number: pr.number,
                  title: pr.title,
                  author: pr.user?.login ?? 'unknown',
                  merged_at: pr.merged_at,
                })),
              ),
            TIMEOUT,
          ),
        );
        pullsBySha.set(sha, p);
      }
      return p;
    };

    const out: PathPulls[] = [];
    for (const path of paths) {
      const commits = await withRetry(() =>
        withTimeout(
          this.octokit.rest.repos.listCommits({
            owner: repo.owner,
            repo: repo.name,
            path,
            per_page: opts.commitsPerPath,
          }),
          TIMEOUT,
        ),
      );
      const shas = [...new Set(commits.data.map((c) => c.sha))];
      // Sequential on purpose: concurrent commits/{sha}/pulls lookups trip GitHub's
      // secondary rate limits (spec R-08). The per-call sha memo still dedupes across paths.
      const pulls: PathPull[] = [];
      for (const sha of shas) {
        pulls.push(...(await pullsForSha(sha)));
      }
      out.push({ path, pulls });
    }
    return out;
  }

  async currentLogin(): Promise<string> {
    const res = await withRetry(() =>
      withTimeout(this.octokit.rest.users.getAuthenticated(), TIMEOUT),
    );
    return res.data.login;
  }
}
