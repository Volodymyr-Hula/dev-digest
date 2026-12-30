import type {
  AuthProvider,
  SecretsProvider,
  GitHubClient,
  GitClient,
  CodeIndex,
  Embedder,
  LLMProvider,
  Provider,
  FeatureModelChoice,
  FeatureModelId,
} from '@devdigest/shared';
import type { AppConfig } from './config.js';
import type { Db } from '../db/client.js';
import { JobRunner } from './jobs.js';
import { runBus, type RunBus } from './sse.js';
import { LocalSecretsProvider } from '../adapters/secrets/local.js';
import { LocalNoAuthProvider } from '../adapters/auth/local.js';
import { OctokitGitHubClient } from '../adapters/github/octokit.js';
import { SimpleGitClient } from '../adapters/git/simple-git.js';
import { RipgrepCodeIndex } from '../adapters/codeindex/ripgrep.js';
import { OpenAIProvider } from '../adapters/llm/openai.js';
import { AnthropicProvider } from '../adapters/llm/anthropic.js';
import { OpenAIEmbedder } from '../adapters/embedder/openai.js';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { estimateCost } from '../adapters/llm/pricing.js';
import { PriceBook } from './price-book.js';
import { ConfigError } from './errors.js';
import { AgentsRepository } from '../modules/agents/repository.js';
import { ReviewRepository } from '../modules/reviews/repository.js';
import type { RepoIntel } from '../modules/repo-intel/types.js';
import { RepoIntelService } from '../modules/repo-intel/service.js';
import { resolveFeatureModel } from '../modules/settings/feature-models.js';
import { type DepGraph, DepCruiseGraph } from '../adapters/depgraph/index.js';
import { type Tokenizer, TiktokenTokenizer } from '../adapters/tokenizer/index.js';
import { HttpRemoteFetcher } from '../adapters/http/index.js';
import type { RemoteFetcher } from '../modules/skills/types.js';
import type { IntentResolver } from '../modules/intent/types.js';
import { IntentRepository } from '../modules/intent/repository.js';
import { IntentService } from '../modules/intent/service.js';
import { SmartDiffService } from '../modules/smart-diff/service.js';
import { BlastRadiusService } from '../modules/blast-radius/service.js';
import type { ProjectContextResolver } from '../modules/project-context/types.js';
import { ProjectContextRepository } from '../modules/project-context/repository.js';
import { ProjectContextService } from '../modules/project-context/service.js';
import { OnboardingRepository } from '../modules/onboarding/repository.js';
import { OnboardingService } from '../modules/onboarding/service.js';
import { BriefRepository } from '../modules/brief/repository.js';
import { BriefService } from '../modules/brief/service.js';
import { EvalsRepository } from '../modules/evals/repository.js';
import { EvalsService } from '../modules/evals/service.js';
import { PullsRepository } from '../modules/pulls/repository.js';
import { PullDetailService } from '../modules/pulls/service.js';
import { MultiAgentRepository } from '../modules/multi-agent/repository.js';
import { MultiAgentService } from '../modules/multi-agent/service.js';
import { LocalRunnerBundleSource } from '../adapters/runner-bundle/local.js';
import type { RunnerBundleSource } from '../modules/ci/types.js';
import { CiRepository } from '../modules/ci/repository.js';
import { CiService } from '../modules/ci/service.js';
import { CiSyncService } from '../modules/ci/sync.js';
import { PullsRepository } from '../modules/pulls/repository.js';
import { PullsService } from '../modules/pulls/service.js';

/**
 * DI container. One per app instance. Holds config, db, the JobRunner,
 * the SSE bus, and lazily-constructed adapters resolved through SecretsProvider.
 *
 * Tests construct a container with `overrides` to inject mock adapters; the
 * Services depend on these interfaces, not the concrete classes.
 */
export interface ContainerOverrides {
  secrets?: SecretsProvider;
  auth?: AuthProvider;
  github?: GitHubClient;
  git?: GitClient;
  codeIndex?: CodeIndex;
  embedder?: Embedder;
  /** Pre-built providers by id (skip key lookup). */
  llm?: Partial<Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>>;
  /** repo-intel facade (T1.1+) — tests inject mock RepoIntel implementations. */
  repoIntel?: RepoIntel;
  /** repo-intel T3 adapters — only the indexer pipeline reads these. */
  depgraph?: DepGraph;
  tokenizer?: Tokenizer;
  /** Outbound fetch of a user-supplied URL (skill import). */
  fetcher?: RemoteFetcher;
  /** PR-intent resolver the review executor calls — tests inject a fake. */
  intent?: IntentResolver;
  /** Project-context resolver the review executor calls — tests inject a fake. */
  projectContext?: ProjectContextResolver;
  /** The built agent-runner an export commits — tests inject a fake. */
  runnerBundle?: RunnerBundleSource;
}

export class Container {
  readonly config: AppConfig;
  readonly db: Db;
  readonly secrets: SecretsProvider;
  readonly auth: AuthProvider;
  readonly jobs: JobRunner;
  readonly runBus: RunBus;

  private _git?: GitClient;
  private _github?: GitHubClient;
  private _codeIndex?: CodeIndex;
  private _embedder?: Embedder;
  private llmCache = new Map<string, LLMProvider>();

  // Shared repositories for cross-cutting entities (agents, reviews/pulls,
  // runs). Constructed here, in the composition root, so consuming modules use
  // `container.agentsRepo` instead of reaching into another module's folder.
  private _agentsRepo?: AgentsRepository;
  private _reviewRepo?: ReviewRepository;
  private _repoIntel?: RepoIntel;
  private _depgraph?: DepGraph;
  private _tokenizer?: Tokenizer;
  private _priceBook?: PriceBook;
  private _fetcher?: RemoteFetcher;
  private _intent?: IntentService;
  private _smartDiff?: SmartDiffService;
  private _blastRadius?: BlastRadiusService;
  private _projectContext?: ProjectContextService;
  private _onboarding?: OnboardingService;
  private _brief?: BriefService;
  private _evals?: EvalsService;
  private _multiAgent?: MultiAgentService;
  private _pullDetail?: PullDetailService;
  private _runnerBundle?: RunnerBundleSource;
  private _ci?: CiService;
  private _ciSync?: CiSyncService;
  private _pulls?: PullsService;

  constructor(config: AppConfig, db: Db, private overrides: ContainerOverrides = {}) {
    this.config = config;
    this.db = db;
    this.secrets = overrides.secrets ?? new LocalSecretsProvider(config.secretsPath);
    this.auth = overrides.auth ?? new LocalNoAuthProvider(db);
    this.runBus = runBus;
    this.jobs = new JobRunner(db);
  }

  get git(): GitClient {
    if (this.overrides.git) return this.overrides.git;
    this._git ??= new SimpleGitClient(this.config.cloneDir, {
      getToken: () => this.secrets.get('GITHUB_TOKEN'),
    });
    return this._git;
  }

  /** SSRF-guarded fetch of one remote file (skill import from a URL). */
  get fetcher(): RemoteFetcher {
    if (this.overrides.fetcher) return this.overrides.fetcher;
    return (this._fetcher ??= new HttpRemoteFetcher());
  }

  get agentsRepo(): AgentsRepository {
    return (this._agentsRepo ??= new AgentsRepository(this.db));
  }

  get reviewRepo(): ReviewRepository {
    return (this._reviewRepo ??= new ReviewRepository(this.db));
  }

  get codeIndex(): CodeIndex {
    if (this.overrides.codeIndex) return this.overrides.codeIndex;
    this._codeIndex ??= new RipgrepCodeIndex(this.git);
    return this._codeIndex;
  }

  /**
   * The repo-intel facade (T1.1). All higher-level features (reviews,
   * blast/onboarding migrations, phantom-gate) code against this interface.
   * Tests inject a mock via `ContainerOverrides.repoIntel`.
   */
  get repoIntel(): RepoIntel {
    if (this.overrides.repoIntel) return this.overrides.repoIntel;
    this._repoIntel ??= new RepoIntelService(this);
    return this._repoIntel;
  }

  /**
   * What the review executor asks for a PR's intent. Override-first like the
   * other getters; otherwise the one real service (so an in-flight derivation
   * is shared with the `/pulls/:id/intent` routes).
   */
  get intent(): IntentResolver {
    return this.overrides.intent ?? this.intentService;
  }

  /** The real PR-intent service: lazy, cached, narrow deps (adapters resolved at use time). */
  get intentService(): IntentService {
    this._intent ??= new IntentService({
      repo: new IntentRepository(this.db),
      github: () => this.github(),
      git: () => this.git,
      llm: (provider) => this.llm(provider),
      resolveModel: (workspaceId) => this.resolveFeatureModel(workspaceId, 'review_intent'),
    });
    return this._intent;
  }

  /** The smart-diff service: lazy, cached, narrow deps (no adapters, no LLM). */
  get smartDiffService(): SmartDiffService {
    this._smartDiff ??= new SmartDiffService({ repo: this.reviewRepo });
    return this._smartDiff;
  }

  /** The blast-radius service: lazy, cached, narrow deps (GitHub resolved at use time, no LLM). */
  get blastRadiusService(): BlastRadiusService {
    this._blastRadius ??= new BlastRadiusService({
      reads: this.reviewRepo,
      repoIntel: this.repoIntel,
      github: () => this.github(),
    });
    return this._blastRadius;
  }

  /**
   * What the review executor asks for a run's project documents. Override-first
   * like `intent`; otherwise the one real service.
   */
  get projectContext(): ProjectContextResolver {
    return this.overrides.projectContext ?? this.projectContextService;
  }

  /** The project-context service: lazy, cached, narrow deps (clone path resolved at use time, no LLM). */
  get projectContextService(): ProjectContextService {
    this._projectContext ??= new ProjectContextService({
      repo: new ProjectContextRepository(this.db),
      repoReads: this.reviewRepo,
      clonePathFor: (repo) => this.git.clonePathFor(repo),
      tokenizer: this.tokenizer,
      globs: this.config.projectDocGlobs,
    });
    return this._projectContext;
  }

  /** The onboarding-tour service: lazy, cached, narrow deps (adapters and LLM resolved at use time). */
  get onboardingService(): OnboardingService {
    this._onboarding ??= new OnboardingService({
      repo: new OnboardingRepository(this.db),
      repoIntel: {
        getIndexState: (id) => this.repoIntel.getIndexState(id),
        getTopFilesByRank: (id, n, opts) => this.repoIntel.getTopFilesByRank(id, n, opts),
        getCriticalPaths: (id) => this.repoIntel.getCriticalPaths(id),
        getFileRank: (id, paths) => this.repoIntel.getFileRank(id, paths),
      },
      projectDocs: {
        list: (ws, id) => this.projectContextService.list(ws, id),
        content: (ws, id, path) => this.projectContextService.content(ws, id, path),
      },
      clonePathFor: (repo) => this.git.clonePathFor(repo),
      tokenizer: {
        count: (text) => this.tokenizer.count(text),
        head: (text, max) => this.tokenizer.head(text, max),
      },
      llm: (provider) => this.llm(provider),
      resolveModel: (workspaceId) => this.resolveFeatureModel(workspaceId, 'onboarding'),
      jobs: this.jobs,
    });
    return this._onboarding;
  }

  /** The PR-brief service: lazy, cached, narrow deps (adapters and the LLM resolved at use time). */
  get briefService(): BriefService {
    this._brief ??= new BriefService({
      repo: new BriefRepository(this.db),
      intent: { get: (ws, prId) => this.intentService.get(ws, prId) },
      blast: { getBlast: (ws, prId) => this.blastRadiusService.getBlast(ws, prId) },
      smartDiff: { get: (ws, prId) => this.smartDiffService.get(ws, prId) },
      // Sorted by name then id: `listEnabled` has no ORDER BY and the spec union order must be stable.
      enabledAgentIds: async (ws) =>
        (await this.agentsRepo.listEnabled(ws))
          .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
          .map((a) => a.id),
      specs: (input) => this.projectContextService.assembleForRun(input),
      llm: (provider) => this.llm(provider),
      resolveModel: (ws) => this.resolveFeatureModel(ws, 'risk_brief'),
      tokenizer: {
        count: (text) => this.tokenizer.count(text),
        head: (text, max) => this.tokenizer.head(text, max),
      },
    });
    return this._brief;
  }

  /** The agent-evals service: lazy, cached, narrow deps (the LLM resolved at use time). */
  get evalsService(): EvalsService {
    this._evals ??= new EvalsService({
      repo: new EvalsRepository(this.db),
      reviews: this.reviewRepo,
      // A run stores the agent's provider as text; the column's enum is the source.
      llm: (provider) => this.llm(provider as Provider),
    });
    return this._evals;
  }

  /** The multi-agent reads: lazy, cached, narrow deps (no adapters, no LLM). */
  get multiAgentService(): MultiAgentService {
    this._multiAgent ??= new MultiAgentService({
      repo: new MultiAgentRepository(this.db),
      reads: this.reviewRepo,
    });
    return this._multiAgent;
  }

  /** PR detail import: the PR page and the review executor share it (GitHub resolved at use time). */
  get pullDetailService(): PullDetailService {
    this._pullDetail ??= new PullDetailService({
      repo: new PullsRepository(this.db),
      reads: this.reviewRepo,
      github: () => this.github(),
    });
    return this._pullDetail;
  get runnerBundle(): RunnerBundleSource {
    if (this.overrides.runnerBundle) return this.overrides.runnerBundle;
    return (this._runnerBundle ??= new LocalRunnerBundleSource(this.config.agentRunnerDist));
  }

  /** The Export-to-CI service: lazy, cached, narrow deps (GitHub resolved at use time, no LLM). */
  get ciService(): CiService {
    this._ci ??= new CiService({
      repo: new CiRepository(this.db),
      agents: this.agentsRepo,
      runner: this.runnerBundle,
      github: () => this.github(),
    });
    return this._ci;
  }

  /** The CI result sync: one per app, so that concurrent requests share a running sync. */
  get ciSyncService(): CiSyncService {
    this._ciSync ??= new CiSyncService({
      repo: new CiRepository(this.db),
      github: () => this.github(),
    });
    return this._ciSync;
  }

  /** PR-list reads that already left the legacy `pulls` route handlers. */
  get pullsService(): PullsService {
    this._pulls ??= new PullsService({ repo: new PullsRepository(this.db) });
    return this._pulls;
  }

  /** Import-graph builder (dependency-cruiser). T3 indexer pipeline only. */
  get depgraph(): DepGraph {
    if (this.overrides.depgraph) return this.overrides.depgraph;
    this._depgraph ??= new DepCruiseGraph();
    return this._depgraph;
  }

  /** Token counter (js-tiktoken) for the repo-map budget search. */
  get tokenizer(): Tokenizer {
    if (this.overrides.tokenizer) return this.overrides.tokenizer;
    this._tokenizer ??= new TiktokenTokenizer();
    return this._tokenizer;
  }

  /**
   * Live OpenRouter pricing for cost attribution. The lister builds a bare
   * OpenRouter provider just for `/models` (no estimator needed) and degrades to
   * `[]` when no key is configured; the static `estimateCost` table is the
   * fallback for OpenAI/Anthropic and a cold/cold-failed cache.
   */
  get priceBook(): PriceBook {
    this._priceBook ??= new PriceBook(async () => {
      try {
        const key = await this.secrets.get('OPENROUTER_API_KEY');
        if (!key) return [];
        return await new OpenRouterProvider(key).listModels();
      } catch {
        return [];
      }
    }, estimateCost);
    return this._priceBook;
  }

  async github(): Promise<GitHubClient> {
    if (this.overrides.github) return this.overrides.github;
    if (this._github) return this._github;
    this.assertNoRealAdapterInTest('GitHub client');
    const token = await this.secrets.get('GITHUB_TOKEN');
    if (!token) throw new ConfigError('GITHUB_TOKEN is not configured');
    this._github = new OctokitGitHubClient(token);
    return this._github;
  }

  /**
   * The workspace's provider+model for a system LLM feature (Settings →
   * feature models), else the registry default. Exposed here so feature
   * modules don't import the settings module.
   */
  resolveFeatureModel(workspaceId: string, id: FeatureModelId): Promise<FeatureModelChoice> {
    return resolveFeatureModel(this, workspaceId, id);
  }

  /** Resolve an LLM provider by id; constructs from the secret key, cached. */
  async llm(id: 'openai' | 'anthropic' | 'openrouter'): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    const cached = this.llmCache.get(id);
    if (cached) return cached;
    this.assertNoRealAdapterInTest(`${id} provider`);
    const provider = await this.buildLlm(id);
    this.llmCache.set(id, provider);
    return provider;
  }

  /**
   * S11 (security hardening) — a provider built from a CANDIDATE key,
   * neither read from nor written to the secrets store and not cached. Used
   * by "Test connection" so a typo is verified before it can overwrite a
   * working key.
   */
  async llmWithKey(id: 'openai' | 'anthropic' | 'openrouter', key: string): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    return this.buildLlm(id, key);
  }

  /** S11 — a GitHub client for a candidate token, not persisted or cached. */
  githubWithToken(token: string): GitHubClient {
    return this.overrides.github ?? new OctokitGitHubClient(token);
  }

  /**
   * Under NODE_ENV=test a real network adapter is never built from the
   * developer's own keys (`~/.devdigest/secrets.json`, process.env): a test that
   * needs one injects a mock through `ContainerOverrides`. Without this, any
   * feature that quietly calls an LLM or GitHub (e.g. PR-intent pre-work in a
   * review) would hit the real service on a machine that has keys, and CI
   * (no keys) and local runs would disagree.
   */
  private assertNoRealAdapterInTest(what: string): void {
    if (this.config.nodeEnv === 'test') {
      throw new ConfigError(`${what} is not injected (NODE_ENV=test never builds a real adapter)`);
    }
  }

  private async buildLlm(
    id: 'openai' | 'anthropic' | 'openrouter',
    keyOverride?: string,
  ): Promise<LLMProvider> {
    if (id === 'openai') {
      const key = keyOverride ?? (await this.secrets.get('OPENAI_API_KEY'));
      if (!key) throw new ConfigError('OPENAI_API_KEY is not configured');
      return new OpenAIProvider(key);
    }
    if (id === 'openrouter') {
      // Single OpenRouter provider lives in reviewer-core (shared with the CI
      // runner); inject the PriceBook so cost attribution uses LIVE OpenRouter
      // prices (with the static table as a fallback) rather than a hardcoded one.
      const key = keyOverride ?? (await this.secrets.get('OPENROUTER_API_KEY'));
      if (!key) throw new ConfigError('OPENROUTER_API_KEY is not configured');
      return new OpenRouterProvider(key, {
        estimateCost: (model, tokensIn, tokensOut) =>
          this.priceBook.estimate(model, tokensIn, tokensOut),
      });
    }
    const key = keyOverride ?? (await this.secrets.get('ANTHROPIC_API_KEY'));
    if (!key) throw new ConfigError('ANTHROPIC_API_KEY is not configured');
    return new AnthropicProvider(key);
  }

  async embedder(): Promise<Embedder> {
    // Injected embedders (tests) always win. Otherwise embeddings are gated by
    // config: when disabled we throw BEFORE constructing the OpenAI client, so
    // the app makes ZERO OpenAI requests. All callers wrap this in try/catch and
    // degrade gracefully (memory/RAG simply returns no hits).
    if (this.overrides.embedder) return this.overrides.embedder;
    if (!this.config.embeddingsEnabled) {
      throw new ConfigError('Embeddings are disabled (set EMBEDDINGS_ENABLED=true to enable memory/RAG)');
    }
    if (this._embedder) return this._embedder;
    const openai = await this.llm('openai');
    this._embedder = new OpenAIEmbedder(openai);
    return this._embedder;
  }

  /**
   * Drop cached provider clients so the next resolve picks up changed secrets.
   * Call after persisting a new API key/PAT via SecretsProvider.set.
   */
  invalidateSecretCaches(): void {
    this.llmCache.clear();
    this._github = undefined;
    this._embedder = undefined;
  }
}
