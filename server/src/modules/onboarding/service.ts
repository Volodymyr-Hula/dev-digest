import {
  OnboardingTour,
  type OnboardingGenerateResponse,
  type OnboardingResponse,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { renderPrompt } from '../../platform/prompts.js';
import {
  DOC_TOKEN_BUDGET,
  LOW_RANK_N,
  ONBOARDING_ERRORS,
  ONBOARDING_JOB_KIND,
  ONBOARDING_LANGUAGE,
  ONBOARDING_PROMPT,
  ONBOARDING_SCHEMA_NAME,
  ONBOARDING_TIMEOUT_MS,
  TIMEOUT_ERROR_PREFIX,
  TOP_FILES_N,
} from './constants.js';
import {
  budgetDocs,
  buildOnboardingMessages,
  collectDraftPaths,
  groundTour,
  isActiveJob,
  isEmptyTour,
  toGenerationState,
} from './helpers.js';
import { discoverSetupSources, isCloned, scanTodos } from './setup-sources.js';
import {
  OnboardingTourDraft,
  type GenerationPayload,
  type GenerationStats,
  type OnboardingDeps,
  type SetupSource,
  type SetupSourceReader,
} from './types.js';

const REAL_SETUP: SetupSourceReader = { isCloned, discover: discoverSetupSources };

/** A README at the repo root (project-context discovery may not list it). */
const isRootReadme = (path: string) => !path.includes('/') && /^README/i.test(path);

/**
 * Onboarding tour — one stored tour per repo, built by a JobRunner job from the
 * repo index, the clone's setup files and docs, and one LLM call; the UI polls
 * `get` for its state. Reads (`get`) touch only the database (NFR-01).
 */
export class OnboardingService {
  /**
   * Repos whose generation is being started right now (same guard as the
   * conventions scan: two concurrent requests must not start two paid runs).
   * One API instance per DB is assumed.
   */
  private readonly starting = new Set<string>();

  constructor(private readonly deps: OnboardingDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private get setup(): SetupSourceReader {
    return this.deps.setup ?? REAL_SETUP;
  }

  /** One-shot at plugin setup. */
  registerJobHandler(): void {
    this.deps.jobs.register(ONBOARDING_JOB_KIND, async (payload, { jobId }) => {
      await this.runGeneration(payload as GenerationPayload, jobId);
    });
  }

  async get(workspaceId: string, repoId: string): Promise<OnboardingResponse> {
    await this.requireRepo(workspaceId, repoId);
    const [stored, job, state] = await Promise.all([
      this.deps.repo.getTour(repoId),
      this.deps.repo.latestGenerationJob(workspaceId, repoId),
      this.deps.repoIntel.getIndexState(repoId),
    ]);
    // A row of an older or foreign shape reads as "no tour" rather than a 500.
    const parsed = stored ? OnboardingTour.safeParse(stored.json) : undefined;
    return {
      tour: parsed?.success ? parsed.data : null,
      generation: toGenerationState(job, this.now()),
      index: {
        last_indexed_sha: state.lastIndexedSha || null,
        files_indexed: state.filesIndexed,
        status: state.status,
      },
    };
  }

  async startGeneration(workspaceId: string, repoId: string): Promise<OnboardingGenerateResponse> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const busy = () =>
      new AppError('generation_active', 'A tour generation is already running for this repo', 409);
    if (this.starting.has(repoId)) throw busy();
    this.starting.add(repoId);
    try {
      const latest = await this.deps.repo.latestGenerationJob(workspaceId, repoId);
      if (isActiveJob(latest, this.now())) throw busy();
      const state = await this.deps.repoIntel.getIndexState(repoId);
      if (state.filesIndexed === 0 || !(await this.cloned(repo))) {
        throw new AppError('not_indexed', ONBOARDING_ERRORS.not_indexed, 409);
      }
      const payload: GenerationPayload = { workspaceId, repoId };
      const job = await this.deps.jobs.enqueue(workspaceId, ONBOARDING_JOB_KIND, payload, {
        retries: 0,
        timeoutMs: ONBOARDING_TIMEOUT_MS,
      });
      // The outcome is recorded on the jobs row (read back by `get`); nobody awaits `done`.
      job.done.catch(() => {});
      return { jobId: job.id };
    } finally {
      this.starting.delete(repoId);
    }
  }

  /**
   * The job body. Extras (model, dropped counts) go to `jobs.payload` whether
   * the run succeeds or fails (NFR-06).
   */
  async runGeneration(payload: GenerationPayload, jobId?: string): Promise<void> {
    const stats: GenerationStats = {};
    try {
      await this.generate(payload, stats);
    } finally {
      if (jobId && Object.keys(stats).length > 0) {
        // Bookkeeping must not mask the run's own error.
        await this.deps.repo.recordJobStats(jobId, stats).catch(() => {});
      }
    }
  }

  private async generate({ workspaceId, repoId }: GenerationPayload, stats: GenerationStats): Promise<void> {
    // `withTimeout` in the JobRunner rejects the job but does not cancel this
    // function, so a late finish must not overwrite the tour: see the deadline check below.
    const deadline = this.now().getTime() + ONBOARDING_TIMEOUT_MS;
    const repo = await this.requireRepo(workspaceId, repoId);
    const state = await this.deps.repoIntel.getIndexState(repoId);
    if (state.filesIndexed === 0) throw new Error(ONBOARDING_ERRORS.not_indexed);
    const root = this.cloneRoot(repo);
    if (!root || !(await this.setup.isCloned(root))) throw new Error(ONBOARDING_ERRORS.not_indexed);

    const sources = await this.setup.discover(root);
    stats.setup_sources = sources.length;
    const docs = await this.loadDocs(workspaceId, repoId, sources);
    const docPaths = new Set(docs.map((d) => d.path));

    const [topFiles, chains, ranked] = await Promise.all([
      this.deps.repoIntel.getTopFilesByRank(repoId, TOP_FILES_N),
      this.deps.repoIntel.getCriticalPaths(repoId),
      this.deps.repoIntel.getTopFilesByRank(repoId, state.filesIndexed),
    ]);
    const lowRank = ranked.slice(-LOW_RANK_N);
    const todos = scanTodos([...sources.filter((s) => s.content), ...docs]);

    const system = await renderPrompt(ONBOARDING_PROMPT, { language: ONBOARDING_LANGUAGE });
    const messages = buildOnboardingMessages({
      system,
      setupSources: sources.filter((s) => !docPaths.has(s.path)),
      setupPaths: sources.map((s) => s.path),
      docs,
      candidates: { topFiles, chains, lowRank, todos },
    });

    let draft: OnboardingTourDraft;
    let model: string;
    try {
      const choice = await this.deps.resolveModel(workspaceId);
      model = choice.model;
      stats.model = model;
      const llm = await this.deps.llm(choice.provider);
      // maxRetries 0: exactly one model call (AC-035) — a reprompt would cost again.
      const res = await llm.completeStructured({
        model,
        schema: OnboardingTourDraft,
        schemaName: ONBOARDING_SCHEMA_NAME,
        messages,
        maxRetries: 0,
      });
      draft = res.data;
    } catch (e) {
      throw new Error(`${ONBOARDING_ERRORS.llm_failed}: ${(e as Error).message}`);
    }

    const paths = collectDraftPaths(draft);
    const indexed = paths.length > 0 ? await this.deps.repoIntel.getFileRank(repoId, paths) : [];
    const { sections, dropped } = groundTour(draft, {
      indexedPaths: new Set(indexed.map((r) => r.path)),
      setupSources: new Map(sources.map((s) => [s.path, s.content])),
    });
    stats.dropped = dropped;
    if (isEmptyTour(sections)) throw new Error(ONBOARDING_ERRORS.empty_result);

    const generatedAt = this.now();
    const checked = OnboardingTour.safeParse({
      ...sections,
      meta: {
        indexed_sha: state.lastIndexedSha || null,
        files_indexed: state.filesIndexed,
        index_status: state.status,
        model,
        generated_at: generatedAt.toISOString(),
        setup_sources: sources.map((s) => s.path),
      },
    });
    if (!checked.success) {
      throw new Error(`${ONBOARDING_ERRORS.llm_failed}: the generated tour does not match the contract`);
    }
    if (generatedAt.getTime() > deadline) {
      throw new Error(`${TIMEOUT_ERROR_PREFIX} after ${ONBOARDING_TIMEOUT_MS}ms`);
    }
    await this.deps.repo.upsertTour(repoId, checked.data, generatedAt);
  }

  /**
   * Docs for the prompt (AC-104): project-context docs plus the root README,
   * in path order within `DOC_TOKEN_BUDGET` tokens; the last one is cut to fit.
   */
  private async loadDocs(
    workspaceId: string,
    repoId: string,
    sources: readonly SetupSource[],
  ): Promise<{ path: string; content: string }[]> {
    const listed = await this.deps.projectDocs.list(workspaceId, repoId);
    const tokens = new Map(listed.docs.map((d) => [d.path, d.tokens]));
    const fromSetup = new Map(sources.filter((s) => s.content).map((s) => [s.path, s.content]));
    for (const [path, content] of fromSetup) {
      if (isRootReadme(path) && !tokens.has(path)) tokens.set(path, this.deps.tokenizer.count(content));
    }
    const slots = budgetDocs([...tokens].map(([path, n]) => ({ path, tokens: n })), DOC_TOKEN_BUDGET);
    const docs: { path: string; content: string }[] = [];
    for (const slot of slots) {
      let content = fromSetup.get(slot.path);
      if (content === undefined) {
        try {
          content = (await this.deps.projectDocs.content(workspaceId, repoId, slot.path)).content;
        } catch {
          continue; // deleted or unreadable since listing — skip it
        }
      }
      docs.push({
        path: slot.path,
        content: slot.limit === null ? content : this.deps.tokenizer.head(content, slot.limit),
      });
    }
    return docs;
  }

  private cloneRoot(repo: { owner: string; name: string }): string | null {
    try {
      return this.deps.clonePathFor(repo);
    } catch {
      return null; // unsafe owner/name — treated as not cloned
    }
  }

  private async cloned(repo: { owner: string; name: string }): Promise<boolean> {
    const root = this.cloneRoot(repo);
    return root !== null && (await this.setup.isCloned(root));
  }

  private async requireRepo(workspaceId: string, repoId: string) {
    const repo = await this.deps.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }
}
