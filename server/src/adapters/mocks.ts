import type { z } from 'zod';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
  Embedder,
  GitHubClient,
  RepoRef,
  PrMeta,
  PrDetail,
  GitHubReviewPayload,
  CreateReviewCommentInput,
  PrReviewComment,
  OpenPrPayload,
  CommitFilesPayload,
  IssueMeta,
  PathPulls,
  GitHubWorkflowRun,
  GitHubWorkflowJob,
  GitHubArtifact,
  ArtifactDownload,
  GitClient,
  CloneOptions,
  UnifiedDiff,
  BlameLine,
  GitCommit,
  CodeIndex,
  CodeMatch,
  CodeSymbol,
  CodeReference,
  AuthProvider,
  AuthUser,
  AuthWorkspace,
  SecretsProvider,
  SecretKey,
} from '@devdigest/shared';
import { parseUnifiedDiff } from './git/diff-parser.js';
import { assertShowFileArgs } from './git/show-file-guard.js';
import type { FetchedFile, RemoteFetcher } from '../modules/skills/types.js';
import type { RunnerBundle, RunnerBundleSource } from '../modules/ci/types.js';
import { AppError } from '../platform/errors.js';

/**
 * Deterministic MOCK adapters for tests/dev — NO real network. Each mirrors the
 * adapter interface. The mock LLM returns a caller-supplied fixture (or a default)
 * for completeStructured, so review/grounding flows can be tested end-to-end.
 */

// ---------- Mock LLM ----------
export interface MockLLMOptions {
  models?: ModelInfo[];
  /** Fixture returned by completeStructured (validated against the schema). */
  structured?: unknown;
  /**
   * Per-schemaName fixtures for flows that call several schemas (e.g.
   * 'ConventionExtraction' in the conventions scan). Looked up
   * by req.schemaName; falls back to `structured` when no entry matches.
   */
  structuredBySchema?: Record<string, unknown>;
  completionText?: string;
  embedding?: number[];
}

export class MockLLMProvider implements LLMProvider {
  readonly id: 'openai' | 'anthropic';
  public calls: { method: string; req: unknown }[] = [];

  constructor(
    id: 'openai' | 'anthropic' = 'openai',
    private opts: MockLLMOptions = {},
  ) {
    this.id = id;
  }

  async listModels(): Promise<ModelInfo[]> {
    this.calls.push({ method: 'listModels', req: null });
    return (
      this.opts.models ?? [
        { id: 'gpt-4.1', provider: this.id === 'anthropic' ? 'anthropic' : 'openai' },
      ]
    );
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    this.calls.push({ method: 'complete', req });
    return {
      text: this.opts.completionText ?? 'mock completion',
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
    };
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    const fixture = this.opts.structuredBySchema?.[req.schemaName] ?? this.opts.structured ?? {};
    const parsed = (req.schema as z.ZodType<T>).safeParse(fixture);
    if (!parsed.success) {
      throw new Error(`MockLLMProvider fixture failed schema: ${parsed.error.message}`);
    }
    return {
      data: parsed.data,
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      raw: JSON.stringify(fixture),
      attempts: 1,
    };
  }

  async embed(texts: string[]): Promise<number[][]> {
    this.calls.push({ method: 'embed', req: texts });
    return texts.map(() => this.opts.embedding ?? new Array(1536).fill(0));
  }
}

// ---------- Mock Embedder ----------
export class MockEmbedder implements Embedder {
  readonly dims = 1536;
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((_, i) => new Array(1536).fill(0).map((_, j) => (i + j) % 2));
  }
}

// ---------- Mock GitHub ----------
export interface MockGitHubOptions {
  pulls?: PrMeta[];
  detail?: Partial<PrDetail>;
  login?: string;
  /** Existing inline review comments returned by listReviewComments. */
  comments?: PrReviewComment[];
  /**
   * Issues returned by getIssue, keyed by number (merged over the default
   * `Issue #N` stub). A `null` entry simulates a 404 (getIssue throws).
   */
  issues?: Record<number, Partial<IssueMeta> | null>;
  /**
   * Canned result of listPullsTouchingPaths, keyed by path. Paths without an
   * entry get the default pulls (two merged PRs and one unmerged). An `Error`
   * makes the call throw it (e.g. `Object.assign(new Error('rate limit'), { status: 429 })`).
   */
  pathPulls?: PathPulls[] | Error;
  /** Canned GitHub Actions / repository data for Export to CI; mutable via `mock.ci`. */
  ci?: MockGitHubCi;
}

/** Data behind the Export-to-CI methods. Maps keyed by repository use "owner/name". */
export interface MockGitHubCi {
  /** Default 'main'. */
  defaultBranch?: string;
  /** File texts keyed `${owner}/${name}:${path}`; a missing key is a 404 (null). */
  files?: Record<string, string>;
  /** An already open PR from any branch (findOpenPr); null = none, even after openPullRequest. */
  openPr?: { url: string } | null;
  /** Runs per repository, newest first. */
  runs?: Record<string, GitHubWorkflowRun[]>;
  /** Jobs per run id. */
  jobs?: Record<number, GitHubWorkflowJob[]>;
  /** Artifacts per run id. */
  artifacts?: Record<number, GitHubArtifact[]>;
  /** Zip bytes per artifact id; a missing id is 'gone'. */
  artifactBytes?: Record<number, Uint8Array>;
  /** PRs per head branch. */
  branchPulls?: Record<string, { number: number; head_sha: string }[]>;
  /** Called before every Export-to-CI method; throw to simulate a GitHub error. */
  onCall?: (call: MockGitHubCall) => void | Promise<void>;
}

export interface MockGitHubCall {
  method: string;
  repo: string;
  args: unknown[];
}

const DEFAULT_PATH_PULLS: PathPulls['pulls'] = [
  { number: 101, title: 'Refactor request pipeline', author: 'marisa.koch', merged_at: '2026-05-20T10:00:00Z' },
  { number: 102, title: 'Fix cache invalidation', author: 'dev.sam', merged_at: '2026-05-10T09:00:00Z' },
  { number: 103, title: 'WIP: experiment (closed unmerged)', author: 'dev.sam', merged_at: null },
];

export class MockGitHubClient implements GitHubClient {
  public posted: { n: number; review: GitHubReviewPayload }[] = [];
  public issueCalls: number[] = [];
  public openedPrs: OpenPrPayload[] = [];
  public committed: CommitFilesPayload[] = [];
  public createdComments: CreateReviewCommentInput[] = [];
  /** Every listPullsTouchingPaths call, for cache/cap assertions. */
  public pathPullsCalls: { paths: string[]; commitsPerPath: number }[] = [];

  /** Every call of an Export-to-CI method (commit and PR included), in order. */
  public ciCalls: MockGitHubCall[] = [];
  /** Live: a test may change it between two calls. */
  public ci: MockGitHubCi;

  constructor(private opts: MockGitHubOptions = {}) {
    this.ci = opts.ci ?? {};
  }

  private async ciCall(method: string, repo: RepoRef, ...args: unknown[]): Promise<string> {
    const call = { method, repo: `${repo.owner}/${repo.name}`, args };
    this.ciCalls.push(call);
    await this.ci.onCall?.(call);
    return call.repo;
  }

  async listPullRequests(_repo: RepoRef): Promise<PrMeta[]> {
    return (
      this.opts.pulls ?? [
        {
          number: 482,
          title: 'Add rate limiting to public API endpoints',
          author: 'marisa.koch',
          branch: 'feat/rate-limit-public',
          base: 'main',
          head_sha: 'a1b2c3d4',
          additions: 247,
          deletions: 38,
          files_count: 9,
          status: 'open',
          opened_at: '2026-06-01T00:00:00Z',
          updated_at: '2026-06-01T03:00:00Z',
        },
      ]
    );
  }

  async getPullRequest(_repo: RepoRef, n: number): Promise<PrDetail> {
    const base: PrDetail = {
      number: n,
      title: 'Add rate limiting to public API endpoints',
      author: 'marisa.koch',
      branch: 'feat/rate-limit-public',
      base: 'main',
      head_sha: 'a1b2c3d4',
      additions: 247,
      deletions: 38,
      files_count: 9,
      status: 'open',
      body: 'Add rate limiting. Closes #471.',
      files: [
        {
          path: 'src/config.ts',
          additions: 4,
          deletions: 0,
          patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
        },
      ],
      commits: [
        { sha: 'a1b2c3d4', message: 'Add limiter', author: 'marisa.koch', committed_at: null },
      ],
      linked_issue: null,
    };
    return { ...base, ...this.opts.detail };
  }

  async postReview(_repo: RepoRef, n: number, review: GitHubReviewPayload): Promise<{ id: string }> {
    this.posted.push({ n, review });
    return { id: `mock-review-${n}` };
  }

  async listReviewComments(_repo: RepoRef, _n: number): Promise<PrReviewComment[]> {
    return this.opts.comments ?? [];
  }

  async createReviewComment(
    _repo: RepoRef,
    _n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment> {
    this.createdComments.push(input);
    return {
      id: this.createdComments.length,
      path: input.path,
      line: input.line,
      original_line: input.line,
      side: input.side ?? 'RIGHT',
      body: input.body,
      user: this.opts.login ?? 'mock-user',
      created_at: '2026-06-01T00:00:00Z',
      html_url: `https://github.com/mock/mock/pull/1#discussion_r${this.createdComments.length}`,
      in_reply_to_id: input.inReplyTo ?? null,
      is_outdated: false,
    };
  }

  async openPullRequest(repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }> {
    await this.ciCall('openPullRequest', repo, payload);
    this.openedPrs.push(payload);
    return { url: 'https://github.com/mock/mock/pull/1' };
  }

  async commitFiles(repo: RepoRef, payload: CommitFilesPayload): Promise<{ branch: string }> {
    await this.ciCall('commitFiles', repo, payload);
    this.committed.push(payload);
    return { branch: payload.branch };
  }

  async findOpenPr(repo: RepoRef, branch: string): Promise<{ url: string } | null> {
    await this.ciCall('findOpenPr', repo, branch);
    if (this.ci.openPr !== undefined) return this.ci.openPr;
    const pr = this.openedPrs.find((p) => p.head === branch);
    return pr ? { url: 'https://github.com/mock/mock/pull/1' } : null;
  }

  async getDefaultBranch(repo: RepoRef): Promise<string> {
    await this.ciCall('getDefaultBranch', repo);
    return this.ci.defaultBranch ?? 'main';
  }

  async getFileText(repo: RepoRef, path: string, ref: string): Promise<string | null> {
    const name = await this.ciCall('getFileText', repo, path, ref);
    return this.ci.files?.[`${name}:${path}`] ?? null;
  }

  async listWorkflowRuns(
    repo: RepoRef,
    workflowFile: string,
    opts: { page: number; perPage: number },
  ): Promise<GitHubWorkflowRun[]> {
    const name = await this.ciCall('listWorkflowRuns', repo, workflowFile, opts);
    const from = (opts.page - 1) * opts.perPage;
    return (this.ci.runs?.[name] ?? []).slice(from, from + opts.perPage);
  }

  async listWorkflowJobs(repo: RepoRef, runId: number): Promise<GitHubWorkflowJob[]> {
    await this.ciCall('listWorkflowJobs', repo, runId);
    return this.ci.jobs?.[runId] ?? [];
  }

  async listRunArtifacts(repo: RepoRef, runId: number): Promise<GitHubArtifact[]> {
    await this.ciCall('listRunArtifacts', repo, runId);
    return this.ci.artifacts?.[runId] ?? [];
  }

  async downloadArtifact(
    repo: RepoRef,
    artifactId: number,
    opts: { maxBytes: number },
  ): Promise<ArtifactDownload> {
    await this.ciCall('downloadArtifact', repo, artifactId, opts);
    const bytes = this.ci.artifactBytes?.[artifactId];
    if (!bytes) return { ok: false, reason: 'gone' };
    if (bytes.byteLength > opts.maxBytes) return { ok: false, reason: 'too_large' };
    return { ok: true, bytes };
  }

  async listPullsForBranch(
    repo: RepoRef,
    branch: string,
  ): Promise<{ number: number; head_sha: string }[]> {
    await this.ciCall('listPullsForBranch', repo, branch);
    return this.ci.branchPulls?.[branch] ?? [];
  }

  async getIssue(_repo: RepoRef, n: number): Promise<IssueMeta> {
    this.issueCalls.push(n);
    const custom = this.opts.issues?.[n];
    if (custom === null) throw new Error(`Not Found: issue #${n}`);
    return { number: n, title: `Issue #${n}`, body: 'mock issue', state: 'open', ...custom };
  }

  async listPullsTouchingPaths(
    _repo: RepoRef,
    paths: string[],
    opts: { commitsPerPath: number },
  ): Promise<PathPulls[]> {
    this.pathPullsCalls.push({ paths: [...paths], commitsPerPath: opts.commitsPerPath });
    const canned = this.opts.pathPulls;
    if (canned instanceof Error) throw canned;
    return paths.map((path) => ({
      path,
      pulls: canned?.find((c) => c.path === path)?.pulls ?? DEFAULT_PATH_PULLS,
    }));
  }

  async currentLogin(): Promise<string> {
    return this.opts.login ?? 'mock-user';
  }
}

// ---------- Mock runner bundle ----------
/** A built agent-runner by default; pass null for "not built". */
export class MockRunnerBundleSource implements RunnerBundleSource {
  constructor(
    public bundle: RunnerBundle | null = {
      script: '// mock devdigest runner\n',
      packageJson: '{"type":"commonjs"}\n',
      size: 25,
      hash: 'mock-runner-hash',
    },
  ) {}

  async read(): Promise<RunnerBundle | null> {
    return this.bundle;
  }
}

// ---------- Mock Git ----------
export interface MockGitOptions {
  diff?: string;
  files?: Record<string, string>;
  /** Name-only diff result (drives the incremental indexer's "changed files since X" path). */
  diffNameOnly?: string[];
  /** Override `currentHead()` so tests can simulate "sha unchanged since last index". */
  head?: string;
  /** Head `currentHead()` returns AFTER `sync()` runs — simulates fetch+reset advancing HEAD. */
  syncedHead?: string;
  /** File contents at a ref, keyed `${ref}:${path}` — what `showFile` returns. */
  filesAtRef?: Record<string, string>;
}

export class MockGitClient implements GitClient {
  public cloned: { repo: RepoRef; url: string }[] = [];
  public syncs: { repo: RepoRef; branch: string }[] = [];
  public fetchedPullHeads: { repo: RepoRef; n: number }[] = [];
  public shownFiles: { repo: RepoRef; ref: string; path: string }[] = [];
  public readFiles: { repo: RepoRef; path: string }[] = [];
  private syncedHead?: string;

  constructor(private opts: MockGitOptions = {}) {}

  clonePathFor(repo: RepoRef): string {
    return `/mock/clones/${repo.owner}/${repo.name}`;
  }
  async clone(repo: RepoRef, url: string, _opts?: CloneOptions): Promise<{ path: string }> {
    this.cloned.push({ repo, url });
    return { path: this.clonePathFor(repo) };
  }
  async fetchPullHead(repo: RepoRef, n: number): Promise<void> {
    this.fetchedPullHeads.push({ repo, n });
  }
  async sync(repo: RepoRef, branch: string): Promise<{ head: string }> {
    this.syncs.push({ repo, branch });
    // After a sync, HEAD advances to syncedHead (or stays at head if unset).
    this.syncedHead = this.opts.syncedHead ?? this.opts.head ?? 'a1b2c3d4';
    return { head: this.syncedHead };
  }
  async currentHead(): Promise<string> {
    return this.syncedHead ?? this.opts.head ?? 'a1b2c3d4';
  }
  async diffNameOnly(): Promise<string[]> {
    return this.opts.diffNameOnly ?? [];
  }
  async diff(): Promise<UnifiedDiff> {
    const raw =
      this.opts.diff ??
      'diff --git a/src/config.ts b/src/config.ts\n--- a/src/config.ts\n+++ b/src/config.ts\n@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,';
    return parseUnifiedDiff(raw);
  }
  async blame(): Promise<BlameLine[]> {
    return [{ line: 1, sha: 'a1b2c3d4', author: 'marisa.koch', date: '2026-06-01', summary: 'init' }];
  }
  async log(): Promise<GitCommit[]> {
    return [{ sha: 'a1b2c3d4', message: 'init', author: 'marisa.koch', date: '2026-06-01' }];
  }
  async readFile(repo: RepoRef, path: string): Promise<string> {
    this.readFiles.push({ repo, path });
    return this.opts.files?.[path] ?? '';
  }
  async showFile(repo: RepoRef, ref: string, path: string): Promise<string> {
    assertShowFileArgs(ref, path);
    this.shownFiles.push({ repo, ref, path });
    const content = this.opts.filesAtRef?.[`${ref}:${path}`];
    if (content === undefined) throw new Error(`fatal: path '${path}' does not exist in '${ref}'`);
    return content;
  }
}

// ---------- Mock CodeIndex ----------
export class MockCodeIndex implements CodeIndex {
  async grep(_repo: RepoRef, pattern: string): Promise<CodeMatch[]> {
    return [{ path: 'src/config.ts', line: 12, text: `match for ${pattern}` }];
  }
  async symbols(): Promise<CodeSymbol[]> {
    return [{ path: 'src/middleware/ratelimit.ts', name: 'rateLimit', kind: 'function', line: 25 }];
  }
  async references(_repo: RepoRef, symbol: string): Promise<CodeReference[]> {
    return [{ fromPath: 'src/api/public/index.ts', toSymbol: symbol, line: 23 }];
  }
}

// ---------- Mock Auth / Secrets ----------
export class MockAuthProvider implements AuthProvider {
  constructor(
    private user: AuthUser = { id: 'u1', email: 'you@local', name: 'You' },
    private workspace: AuthWorkspace = { id: 'w1', name: 'default' },
  ) {}
  async currentUser(): Promise<AuthUser> {
    return this.user;
  }
  async currentWorkspace(): Promise<AuthWorkspace> {
    return this.workspace;
  }
}

export class MockSecretsProvider implements SecretsProvider {
  constructor(private secrets: Partial<Record<string, string>> = {}) {}
  async get(key: SecretKey): Promise<string | undefined> {
    return this.secrets[key as string];
  }
}

/** Test double for the URL-import fetcher: serves canned files by URL. */
export class MockRemoteFetcher implements RemoteFetcher {
  readonly requested: string[] = [];
  constructor(private files: Record<string, { body: string | Uint8Array; contentType?: string }> = {}) {}
  async get(url: string): Promise<FetchedFile> {
    this.requested.push(url);
    const f = this.files[url];
    if (!f) throw new AppError('fetch_failed', 'The URL responded with 404', 422);
    const bytes = typeof f.body === 'string' ? new TextEncoder().encode(f.body) : f.body;
    return { bytes, contentType: f.contentType ?? 'text/plain', url };
  }
}
