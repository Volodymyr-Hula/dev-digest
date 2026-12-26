import PQueue from 'p-queue';
import type { Container } from '../../platform/container.js';
import type { Provider, Review, RunTrace, UnifiedDiff } from '@devdigest/shared';
import { reviewPullRequest, countBlockers } from '@devdigest/reviewer-core';
import { RunLogger } from '../../platform/run-logger.js';
import { safeDbError } from '../../platform/db-error.js';
import type { AgentRow, RepoRow } from '../../db/rows.js';
import type { ReviewRepository, FindingRow, PullRow, ReviewRow } from './repository.js';
import { REVIEW_CONCURRENCY, REVIEW_STRATEGY } from './constants.js';
import { renderSkillsForPrompt, taskLine } from './helpers.js';
import { loadDiff, type LoadedDiff } from './diff-loader.js';

/** Thrown by a run when the user cancels it mid-flight (between map files). */
export class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'RunCancelledError';
  }
}

/** Minimal structured logger (pino-compatible: (obj, msg)) for runtime logs. */
export type Logger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
  debug: (obj: unknown, msg?: string) => void;
};

/** A failed query's message holds the SQL and its parameters; keep the driver's reason only. */
const errorText = (err: unknown): string => safeDbError(err)?.message ?? (err as Error).message;

// A reduced "Review per file" — same schema as Review (the model returns a small
// Review per file; we merge findings + take the worst verdict / mean score).
export type RunOutcome = {
  review: ReviewRow;
  findings: FindingRow[];
  grounding: string;
  raw: Review;
};

/**
 * Owns the background execution of queued agent runs (extracted from
 * ReviewService). Loads the diff + intent once, then
 * map-reduces each agent (at most REVIEW_CONCURRENCY at a time), streaming events over the runBus and persisting each
 * review. Per-agent failures are isolated.
 */
export class ReviewRunExecutor {
  constructor(
    private container: Container,
    private repo: ReviewRepository,
    private agents: Container['agentsRepo'],
  ) {}

  /**
   * Background execution of the queued agent runs (NOT awaited by the route).
   * Loads the diff + intent once, then map-reduces the agents (at most
   * REVIEW_CONCURRENCY at a time), streaming events
   * over the runBus and persisting each review. Per-agent failures are isolated.
   */
  async executeRuns(
    workspaceId: string,
    pull: PullRow,
    repo: RepoRow,
    jobs: { agent: AgentRow; runId: string }[],
    logger?: Logger,
  ): Promise<void> {
    // ONE logger fanned out over every queued run: shared pre-work (diff +
    // intent) is streamed into each target agent's Live Log and persisted into
    // each run's trace. Per-agent work below narrows it to a single run.
    const runLog = new RunLogger(
      this.container.runBus,
      jobs.map((j) => j.runId),
      logger,
      { prId: pull.id },
    );

    // Pre-work failure (e.g. diff load) fails EVERY run that is still queued (one
    // cancelled meanwhile stays cancelled). The error was already emitted via
    // runLog (fanned out → in each run's buffer); here we mark the rows failed and
    // persist the buffered log so it survives a reload.
    const failAll = async (msg: string) => {
      await Promise.all(
        jobs.map(async ({ runId, agent }) => {
          await this.repo.failQueuedRun(runId, msg).catch(() => undefined);
          await this.closeUnstartedRun(runId, pull, agent);
        }),
      );
    };

    let loaded: LoadedDiff;
    try {
      loaded = await runLog.step('Loading PR diff', () => loadDiff(this.container, this.repo, pull, repo, runLog), {
        kind: 'tool',
      });
    } catch (err) {
      runLog.error(`Failed to load PR diff: ${errorText(err)}`);
      await failAll(`Failed to load PR diff: ${errorText(err)}`);
      return;
    }
    const { diff } = loaded;
    runLog.info(`Diff ready — ${diff.files.length} changed file(s); starting ${jobs.length} agent run(s)`);

    // PR intent — resolved ONCE for all queued agents. It never throws: on a
    // failure the service logs it into every run and we review without it.
    const resolvedIntent = await this.container.intent.resolveForReview(
      workspaceId,
      loaded.pull,
      repo,
      diff,
      runLog,
      logger,
    );

    // One queue per request: each request has its own limit.
    const queue = new PQueue({ concurrency: REVIEW_CONCURRENCY });
    await Promise.all(
      jobs.map((job) =>
        queue.add(
          () =>
            this.runQueuedJob(
              workspaceId,
              repo,
              loaded,
              job,
              runLog,
              resolvedIntent?.promptText,
              logger,
            ),
          { throwOnTimeout: true },
        ),
      ),
    );
  }

  /**
   * One queue task: claim the queued row, then review. Never throws, so one
   * agent cannot reject the whole batch.
   */
  private async runQueuedJob(
    workspaceId: string,
    repo: RepoRow,
    loaded: LoadedDiff,
    { agent, runId }: { agent: AgentRow; runId: string },
    runLog: RunLogger,
    intent: string | undefined,
    logger?: Logger,
  ): Promise<void> {
    const { pull } = loaded;
    const agentStart = Date.now();
    try {
      // The DB row decides whether the run may start: no row means it was
      // cancelled or deleted while queued, so no LLM call is made.
      if (!(await this.repo.claimQueuedRun(runId))) {
        await this.closeUnstartedRun(runId, pull, agent);
        return;
      }
    } catch (err) {
      const msg = errorText(err);
      runLog.forRun(runId, { agent: agent.name }).error(`Failed to start run: ${msg}`);
      await this.repo.failQueuedRun(runId, msg).catch(() => undefined);
      await this.closeUnstartedRun(runId, pull, agent);
      return;
    }
    logger?.info(
      { runId, agent: agent.name, provider: agent.provider, model: agent.model, prId: pull.id },
      `review: agent "${agent.name}" started (${agent.provider}/${agent.model})`,
    );
    try {
      const outcome = await this.runOneAgent(
        workspaceId,
        repo,
        loaded,
        agent,
        runId,
        runLog,
        intent,
      );
      logger?.info(
        {
          runId,
          agent: agent.name,
          findings: outcome.findings.length,
          grounding: outcome.grounding,
          durationMs: Date.now() - agentStart,
        },
        `review: agent "${agent.name}" done — ${outcome.findings.length} finding(s)`,
      );
    } catch (err) {
      // runOneAgent already persisted the failure/cancel (status + error +
      // trace) and completed the bus; here we only log at the run level.
      const cancelled = err instanceof RunCancelledError;
      logger?.[cancelled ? 'info' : 'error'](
        { runId, agent: agent.name, err: errorText(err), durationMs: Date.now() - agentStart },
        `review: agent "${agent.name}" ${cancelled ? 'cancelled' : 'failed'}`,
      );
    }
  }

  /**
   * End a run that never reached the agent: save its log and close its stream.
   * The row's status is left as it is. Best-effort: a deleted run has no row to
   * hang a trace on.
   */
  private async closeUnstartedRun(runId: string, pull: PullRow, agent: AgentRow): Promise<void> {
    await this.repo
      .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
      .catch(() => undefined);
    this.container.runBus.complete(runId);
  }

  /** Execute a single agent's review against a PR, streaming progress. */
  private async runOneAgent(
    workspaceId: string,
    repo: RepoRow,
    { pull, diff, reviewedSha }: LoadedDiff,
    agent: AgentRow,
    runId: string,
    parentLog: RunLogger,
    intent?: string,
  ): Promise<RunOutcome> {
    const start = Date.now();
    // Narrow the fanned-out pre-work logger to THIS run; the shared diff/intent
    // events are already in this run's buffer, so the persisted trace below
    // (built from the buffer) includes them too.
    const runLog = parentLog.forRun(runId, { agent: agent.name });

    runLog.info(`Starting review with agent "${agent.name}" (${agent.provider}/${agent.model})`);

    try {
      // Resolve the agent's LLM provider. (container.llm throws if the provider
      // key is missing — caught below and persisted as a failed run.)
      const llm = await runLog.step(
        `Resolving ${agent.provider} provider`,
        () => this.container.llm(agent.provider as Provider),
        { kind: 'tool' },
      );

      // Per-agent repo-intel toggle (Agent editor). When an agent opts out we
      // skip all enrichment entirely so its prompt is identical to the
      // repo-intel-off baseline — independent of the global REPO_INTEL_ENABLED
      // flag, which still gates the facade internally.
      const repoIntelOn = agent.repoIntel !== false;
      if (!repoIntelOn) runLog.info('Repo intel disabled for this agent — skipping context enrichment');

      // T1.3 — callers-in-prompt. Best-effort: when repo-intel is off the facade
      // returns []; we omit the section and behavior is identical to the
      // pre-T1.3 prompt (acceptance #10).
      const callersDigest = repoIntelOn
        ? await this.buildCallersDigest(pull.repoId, diff, runLog)
        : undefined;

      // T3 — repo skeleton + "changed files are top-5%" framing. Both best-
      // effort: when repo-intel is off / unindexed the facade degrades and the
      // prompt is identical to the pre-T3 shape.
      const repoMap = repoIntelOn ? await this.buildRepoMapDigest(pull.repoId, runLog) : undefined;
      const rankNote = repoIntelOn ? await this.buildRankNote(pull.repoId, diff, runLog) : '';

      const task = taskLine(pull) + rankNote;

      // Skills: every enabled skill linked to the agent goes into the prompt IN
      // FULL (no lazy loading), ordered by name; untrusted ones are wrapped.
      const linkedSkills = await this.agents.linkedSkills(agent.id);
      const skills = renderSkillsForPrompt(linkedSkills.map((l) => l.skill));
      if (skills.used.length > 0) {
        runLog.info(
          `Attached ${skills.used.length} skill(s): ${skills.used.map((s) => s.name).join(', ')}`,
        );
      }

      // Project context (SPEC-01): repo Markdown docs attached to the agent and
      // its enabled skills, read from the clone. Best-effort (NFR-07): any
      // failure runs the review without the section.
      const projectContext = await this.resolveProjectContext(workspaceId, agent.id, repo, runLog);

      // ---- Engine: assemble → single-pass → grounding -----------------------
      // The pure review pipeline lives in @devdigest/reviewer-core (shared with
      // the CI runner). The service owns only I/O: repo-intel context resolution
      // above, and persistence + observability below.
      const outcome = await reviewPullRequest({
        systemPrompt: agent.systemPrompt,
        model: agent.model,
        diff,
        llm,
        // Per-agent review strategy (configured in the Agent editor); falls back
        // to the studio default. single-pass = whole diff in one call.
        strategy: agent.strategy ?? REVIEW_STRATEGY,
        // T1.3 — pass the callers digest only when we built one. assemblePrompt
        // omits the section when this is empty/undefined.
        ...(callersDigest ? { callers: callersDigest } : {}),
        // T3 — repo skeleton, same omit-when-empty contract.
        ...(repoMap ? { repoMap } : {}),
        // PR author's description/body — untrusted; assemblePrompt wraps +
        // truncates it. Omitted when the PR has no body.
        ...(pull.body ? { prDescription: pull.body } : {}),
        // Why the PR exists (rendered by the intent module); omitted when none.
        ...(intent ? { intent } : {}),
        ...(skills.texts.length > 0 ? { skills: skills.texts } : {}),
        ...(projectContext.docs.length > 0 ? { specs: projectContext.docs } : {}),
        task,
        sessionId: `${repo.owner}/${repo.name}#${pull.number}:${agent.name}`,
        onEvent: (e) => runLog.event(e.kind, e.msg, e.data),
        checkCancelled: () => {
          if (this.container.runBus.isCancelled(runId)) throw new RunCancelledError();
        },
      });
      const { tokensIn, tokensOut, costUsd, grounding } = outcome;

      const keptFindings = outcome.review.findings;

      // ---- Persist review + findings ----------------------------------------
      const review = await this.repo.insertReview({
        workspaceId,
        prId: pull.id,
        agentId: agent.id,
        runId,
        kind: 'review',
        verdict: outcome.review.verdict,
        summary: outcome.review.summary,
        score: outcome.review.score,
        model: agent.model,
      });
      const findingRows = await this.repo.insertFindings(review.id, keptFindings);
      runLog.result(`Persisted review ${review.id} with ${findingRows.length} finding(s)`);

      // Mark the commit this review ran against so the PR list can tell
      // reviewed / needs-review (head moved) / stale apart. Unknown for stored
      // files: then the PR keeps its status.
      if (reviewedSha) await this.repo.markReviewed(pull.id, reviewedSha);

      const durationMs = Date.now() - start;

      // Deterministic blocker count (severity ≥ the agent's gate) — the signal
      // the timeline colors on, NOT the model's self-reported verdict.
      const blockers = countBlockers(keptFindings, agent.ciFailOn);

      // ---- Observability: agent_runs + ONE run_traces document --------------
      // The trace is saved BEFORE the run is marked done, so a reader that sees
      // a terminal status always finds the trace (no done-without-trace window).
      const trace: RunTrace = {
        config: {
          agent: agent.name,
          version: String(agent.version),
          provider: agent.provider,
          model: agent.model,
          pr: pull.number,
          source: 'local',
        },
        stats: {
          duration_ms: durationMs,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          cost_usd: costUsd,
          findings: findingRows.length,
          grounding,
        },
        prompt_assembly: outcome.assembly,
        tool_calls: outcome.chunks.map((c) => ({
          tool: 'review_file',
          args: c.label,
          meta: outcome.mode,
          ms: Math.round(durationMs / Math.max(outcome.chunks.length, 1)),
        })),
        raw_output: outcome.raw,
        memory_pulled: [],
        // Paths actually injected, in prompt order (AC-080).
        specs_read: projectContext.entries
          .filter((e) => e.status === 'included' || e.status === 'truncated')
          .map((e) => e.path),
        skills_used: skills.used,
        project_context: projectContext.entries,
        project_context_tokens: projectContext.tokens,
        // Persisted log = the run's FULL event buffer (incl. shared pre-work:
        // diff load + intent), not just events recorded inside this method.
        log: runLog.logFor(runId),
      };
      runLog.info('Run complete; trace persisted');
      await this.repo.saveRunTrace(runId, trace);
      await this.repo.completeAgentRun(runId, {
        status: 'done',
        durationMs,
        tokensIn,
        tokensOut,
        costUsd,
        findingsCount: findingRows.length,
        grounding,
        score: outcome.review.score,
        blockers,
        error: null,
      });
      this.container.runBus.complete(runId);

      return { review, findings: findingRows, grounding, raw: outcome.review };
    } catch (err) {
      // Failure/cancel: persist status + the error text + the log-so-far so the
      // run (and WHY it failed) is visible on the UI after a reload.
      const cancelled = err instanceof RunCancelledError;
      const status = cancelled ? 'cancelled' : 'failed';
      const msg = cancelled ? 'Cancelled by user' : (err as Error).message;
      runLog.error(cancelled ? 'Run cancelled by user' : `Run failed: ${msg}`);
      await this.repo
        .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed', Date.now() - start))
        .catch(() => undefined);
      await this.repo
        .completeAgentRun(runId, {
          status,
          durationMs: Date.now() - start,
          tokensIn: 0,
          tokensOut: 0,
          costUsd: null,
          findingsCount: 0,
          grounding: '0/0 passed',
          error: msg,
        })
        .catch(() => undefined);
      this.container.runBus.complete(runId);
      throw err;
    }
  }

  /**
   * Build a compact "Callers of changed symbols" digest for the prompt.
   *
   * Returns `undefined` when nothing should be added (flag off, no callers
   * found, or repo-intel errors) — `reviewPullRequest` omits the section in
   * that case (acceptance #10: flag off → identical prompt).
   *
   * Compact format: one bullet per caller, grouped by file. Trimmed (limit 10
   * rows per `getCallerSignatures` call) so the section stays under ~600
   * tokens even on heavy PRs.
   */
  private async buildCallersDigest(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return undefined;
    let rows;
    try {
      rows = await this.container.repoIntel.getCallerSignatures(repoId, changedFiles, 10);
    } catch (err) {
      // Never let an enrichment break the run — surface only as a Live Log info.
      runLog.info(`callers digest: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
    if (rows.length === 0) return undefined;

    const byFile = new Map<string, string[]>();
    for (const r of rows) {
      const lines = byFile.get(r.file) ?? [];
      lines.push(`- \`${r.symbol}\` — ${r.signature}`);
      byFile.set(r.file, lines);
    }
    const out: string[] = [];
    for (const [file, lines] of byFile) {
      out.push(`### ${file}`);
      out.push(...lines);
    }
    runLog.info(`callers digest: ${rows.length} caller signature(s) attached`);
    return out.join('\n');
  }

  /**
   * SPEC-01 — the run's project documents. Reads files only (no LLM call,
   * AC-072). Never breaks the run (NFR-07): on error the review runs without
   * the `## Project context` section and the trace records no entries.
   */
  private async resolveProjectContext(
    workspaceId: string,
    agentId: string,
    repo: RepoRow,
    runLog: RunLogger,
  ): Promise<{ docs: { path: string; content: string }[]; entries: NonNullable<RunTrace['project_context']>; tokens: number }> {
    try {
      const ctx = await this.container.projectContext.assembleForRun({ workspaceId, agentId, repo });
      if (ctx.entries.length > 0) {
        runLog.info(`Project context: ${ctx.docs.length} doc(s), ≈${ctx.tokens} tokens`);
      }
      return ctx;
    } catch (err) {
      runLog.info(`Project context skipped — ${(err as Error).message}`);
      return { docs: [], entries: [], tokens: 0 };
    }
  }

  /**
   * T3 — fetch the cached repo skeleton for the prompt's `## Repo skeleton`
   * slot. Returns `undefined` when repo-intel is off / the repo isn't indexed
   * (the facade degrades), so the prompt stays identical to the pre-T3 shape.
   */
  private async buildRepoMapDigest(
    repoId: string,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    try {
      const map = await this.container.repoIntel.getRepoMap(repoId);
      if (map.degraded || map.text.trim().length === 0) return undefined;
      runLog.info(`repo map: ${map.tokens} token(s) attached (cached=${map.cached})`);
      return map.text;
    } catch (err) {
      runLog.info(`repo map: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
  }

  /**
   * T3 — a one-line "N of M changed files are in the top 5% most-depended-on"
   * note appended to the task framing, so the model prioritises hot core files.
   * Empty string when repo-intel is off / no changed file is hot.
   */
  private async buildRankNote(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return '';
    try {
      const ranks = await this.container.repoIntel.getFileRank(repoId, changedFiles);
      if (ranks.length === 0) return '';
      const hot = ranks.filter((r) => r.percentile >= 95);
      if (hot.length === 0) return '';
      runLog.info(`file rank: ${hot.length}/${changedFiles.length} changed file(s) in top 5%`);
      return `\n\n${hot.length} of ${changedFiles.length} changed file(s) are in the top 5% most-depended-on (high blast risk) — prioritise their correctness.`;
    } catch {
      return '';
    }
  }

  /**
   * A minimal RunTrace whose `log` is the run's full SSE buffer — persisted on
   * failure/cancel (and pre-work failures) so the events (and WHY it failed)
   * survive a reload, not just the in-memory stream.
   */
  private traceFromBuffer(
    runId: string,
    pull: PullRow,
    agent: AgentRow,
    grounding: string,
    durationMs = 0,
  ): RunTrace {
    return {
      config: {
        agent: agent.name,
        version: String(agent.version),
        provider: agent.provider,
        model: agent.model,
        pr: pull.number,
        source: 'local',
      },
      stats: { duration_ms: durationMs, tokens_in: 0, tokens_out: 0, cost_usd: null, findings: 0, grounding },
      prompt_assembly: { system: agent.systemPrompt, skills: null, memory: null, specs: null, user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      skills_used: [],
      log: this.container.runBus.buffer(runId).map((e) => ({ t: e.t, kind: e.kind, msg: e.msg })),
    };
  }
}
