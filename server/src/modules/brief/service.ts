import {
  PrBrief,
  PrBriefGenerated,
  type PrBriefResponse,
  type StructuredResult,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { TimeoutError, withTimeout } from '../../platform/resilience.js';
import type { PullRow, RepoRow } from './repository.js';
import {
  BRIEF_MAX_OUTPUT_TOKENS,
  BRIEF_MAX_RETRIES,
  BRIEF_SCHEMA_NAME,
  BRIEF_TIMEOUT_MESSAGE,
  BRIEF_TIMEOUT_MS,
  MAX_RUN_ERROR_CHARS,
} from './constants.js';
import {
  buildBriefMessages,
  isStale,
  mergeSpecDocs,
  missingInputs,
  sanitizeGenerated,
  toIntentSnapshot,
} from './helpers.js';
import type { BriefFileInput, BriefLogger, BriefServiceDeps } from './types.js';

/** State of one generation, shared with the timeout handler. */
interface RunContext {
  /** Set when the timeout fired: a late result must not be stored, logged or written to the run. */
  aborted: boolean;
  runId: string | null;
  callStart: number;
  model: string;
  inputTokens: number;
}

function errorText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, MAX_RUN_ERROR_CHARS);
}

/** An optional input: a failing read means "absent", never a failed generation. */
async function guarded<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

/**
 * PR Brief — one model call turns the PR's intent, blast radius, changed files, description
 * and attached specs into a summary, risk areas and review focus. The result is stored per PR
 * (one row, replaced by each generation); reading it never calls a model.
 */
export class BriefService {
  /** Generations running now, by PR: an overlapping caller awaits the first instead of paying twice. */
  private readonly inflight = new Map<string, Promise<PrBriefResponse>>();

  constructor(private readonly deps: BriefServiceDeps) {}

  private clock(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** The stored brief (never calls a model) and whether the PR's head moved since. */
  async get(workspaceId: string, prId: string, logger?: BriefLogger): Promise<PrBriefResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const json = await this.deps.repo.getBrief(prId);
    if (json === undefined) return { brief: null, stale: false };
    const parsed = PrBrief.safeParse(json);
    if (!parsed.success) {
      // A row from an older shape is no brief: the user can generate a new one.
      logger?.warn({ event: 'brief.unreadable', prId }, 'brief: stored json does not parse');
      return { brief: null, stale: false };
    }
    return { brief: parsed.data, stale: isStale(parsed.data, pull.headSha) };
  }

  /** Generate now (replacing the stored brief). A second caller during a run shares its result. */
  async generate(workspaceId: string, prId: string, logger?: BriefLogger): Promise<PrBriefResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const running = this.inflight.get(prId);
    if (running) return running;
    const promise = this.run(workspaceId, pull, logger).finally(() => this.inflight.delete(prId));
    this.inflight.set(prId, promise);
    return promise;
  }

  // ---- generation ------------------------------------------------------------

  private async run(workspaceId: string, pull: PullRow, logger?: BriefLogger): Promise<PrBriefResponse> {
    const ctx: RunContext = { aborted: false, runId: null, callStart: 0, model: '', inputTokens: 0 };
    try {
      const brief = await withTimeout(
        this.compute(workspaceId, pull, ctx, logger),
        this.deps.timeoutMs ?? BRIEF_TIMEOUT_MS,
      );
      return { brief, stale: false };
    } catch (err) {
      const timedOut = err instanceof TimeoutError;
      if (timedOut) ctx.aborted = true;
      const failure = timedOut ? new AppError('brief_timeout', BRIEF_TIMEOUT_MESSAGE, 504) : err;
      await this.failRun(pull.id, ctx, failure, logger);
      throw failure;
    }
  }

  private async compute(
    workspaceId: string,
    pull: PullRow,
    ctx: RunContext,
    logger?: BriefLogger,
  ): Promise<PrBrief> {
    const { deps } = this;
    const repo = await deps.repo.getRepo(workspaceId, pull.repoId);
    if (!repo) throw new NotFoundError('Repository not found');

    // Model and provider are resolved before anything else: a missing key is a config
    // error (no run row, no model call), not a failed generation.
    const choice = await deps.resolveModel(workspaceId);
    const llm = await deps.llm(choice.provider);
    ctx.model = choice.model;

    const [intent, blast, smartDiff, specDocs] = await Promise.all([
      guarded(() => deps.intent.get(workspaceId, pull.id)),
      guarded(() => deps.blast.getBlast(workspaceId, pull.id)),
      deps.smartDiff.get(workspaceId, pull.id),
      this.gatherSpecs(workspaceId, repo),
    ]);
    const files: BriefFileInput[] = smartDiff.groups.flatMap((g) =>
      g.files.map((f) => ({ path: f.path, role: g.role, additions: f.additions, deletions: f.deletions })),
    );
    const description = (pull.body ?? '').trim();

    const prompt = buildBriefMessages(
      { title: pull.title, description, intent: intent ? toIntentSnapshot(intent) : null, blast, files, specs: specDocs },
      deps.tokenizer,
    );
    ctx.inputTokens = prompt.inputTokens;
    const allowed = new Set([...files.map((f) => f.path), ...prompt.callerPaths]);

    if (ctx.aborted) throw new Error('brief generation aborted');
    const runId = await deps.repo.createBriefRun({
      workspaceId,
      prId: pull.id,
      provider: choice.provider,
      model: choice.model,
    });
    ctx.runId = runId;
    ctx.callStart = this.clock();
    const result: StructuredResult<PrBriefGenerated> = await llm.completeStructured({
      model: choice.model,
      schema: PrBriefGenerated,
      schemaName: BRIEF_SCHEMA_NAME,
      messages: prompt.messages,
      maxTokens: BRIEF_MAX_OUTPUT_TOKENS,
      maxRetries: BRIEF_MAX_RETRIES,
    });
    // The timeout already answered the caller and failed the run: store nothing.
    if (ctx.aborted) throw new Error('brief generation aborted');

    const sanitized = sanitizeGenerated(result.data, allowed);
    const candidate: PrBrief = {
      summary: sanitized.summary,
      risks: { risks: sanitized.risks },
      review_focus: sanitized.review_focus,
      intent: intent ? toIntentSnapshot(intent) : null,
      blast,
      history: null,
      head_sha: pull.headSha,
      generated_at: new Date(this.clock()).toISOString(),
      model: choice.model,
      provider: choice.provider,
      tokens_in: result.tokensIn,
      tokens_out: result.tokensOut,
      cost_usd: result.costUsd,
      missing_inputs: missingInputs({
        intent: intent !== null,
        blast: blast !== null,
        description: description.length > 0,
        specs: specDocs.length > 0,
      }),
      dropped_refs: sanitized.dropped_refs,
    };
    // Explicit safeParse + plain Error: a ZodError would reach the client as 422.
    const parsed = PrBrief.safeParse(candidate);
    if (!parsed.success) {
      throw new Error(`generated brief violates the PrBrief contract: ${parsed.error.message}`);
    }

    await deps.repo.upsertBrief(pull.id, parsed.data);
    // The timeout may fire while storing: it then owns the run row (already failed).
    if (ctx.aborted) return parsed.data;
    await deps.repo.completeBriefRun(runId, {
      status: 'done',
      durationMs: this.clock() - ctx.callStart,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      costUsd: result.costUsd,
      attempts: result.attempts,
    });
    logger?.info(
      {
        event: 'brief.generated',
        prId: pull.id,
        model: choice.model,
        model_calls: 1,
        input_tokens: prompt.inputTokens,
        dropped_refs: parsed.data.dropped_refs,
      },
      'brief: generated',
    );
    return parsed.data;
  }

  /** Union of the enabled agents' attached docs; one agent's failure never blocks the others. */
  private async gatherSpecs(workspaceId: string, repo: RepoRow) {
    const agentIds = await this.deps.enabledAgentIds(workspaceId).catch(() => [] as string[]);
    const perAgent = await Promise.all(
      agentIds.map((agentId) =>
        this.deps
          .specs({ workspaceId, agentId, repo })
          .then((r) => r.docs)
          .catch(() => []),
      ),
    );
    return mergeSpecDocs(perAgent);
  }

  /** Close the run row as failed (when a model request started) and log it. */
  private async failRun(prId: string, ctx: RunContext, err: unknown, logger?: BriefLogger): Promise<void> {
    if (ctx.runId === null) return;
    await this.deps.repo
      .completeBriefRun(ctx.runId, {
        status: 'failed',
        durationMs: this.clock() - ctx.callStart,
        tokensIn: 0,
        tokensOut: 0,
        costUsd: null,
        attempts: null,
        error: errorText(err),
      })
      .catch(() => undefined);
    logger?.warn(
      {
        event: 'brief.failed',
        prId,
        model: ctx.model,
        model_calls: 1,
        input_tokens: ctx.inputTokens,
        errorName: err instanceof Error ? err.name : 'Error',
      },
      'brief: failed',
    );
  }

  private async requirePull(workspaceId: string, prId: string): Promise<PullRow> {
    const pull = await this.deps.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }
}
