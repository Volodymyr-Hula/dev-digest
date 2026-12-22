import PQueue from 'p-queue';
import type { EvalFinding, EvalTrial } from '@devdigest/shared';
import { reviewPullRequest, wrapUntrusted, type ReviewStrategy } from '@devdigest/reviewer-core';
import { safeDbError } from '../../platform/db-error.js';
import { renderSkillsForPrompt } from '../../platform/skill-prompt.js';
import { REVIEW_TASK_RULES } from '../reviews/constants.js';
import { EVAL_CONCURRENCY, MAX_ERROR_CHARS } from './constants.js';
import { dbText } from './db-text.js';
import { parseCaseDiff } from './diff.js';
import type { EvalsRepository } from './repository.js';
import { poolMetrics, runStatus, scoreCase, scoreTrial, sumCounts, type TrialScore } from './scorer.js';
import type {
  EvalCaseSnapshot,
  EvalLlmResolver,
  EvalLogger,
  NewResult,
  RunExecutionInput,
  RunTotals,
  ScoreCounts,
} from './types.js';

/** The repository calls of a run in progress. */
export type ExecutorRepo = Pick<
  EvalsRepository,
  'loadForExecution' | 'isRunning' | 'addProgress' | 'insertResult' | 'finishRun' | 'failRun'
>;

export interface EvalRunExecutorDeps {
  repo: ExecutorRepo;
  llm: EvalLlmResolver;
}

interface TrialOutcome {
  trial: EvalTrial;
  /** Null when the trial errored. */
  score: TrialScore | null;
}

interface CaseOutcome {
  status: NewResult['status'];
  counts: ScoreCounts;
  error: string | null;
  trials: EvalTrial[];
}

const errorText = (err: unknown): string =>
  dbText(
    (safeDbError(err)?.message ?? (err instanceof Error ? err.message : String(err))).slice(
      0,
      MAX_ERROR_CHARS,
    ),
  ) || 'Unknown error';

/** The error's class only: its message may quote the diff or the model's output. */
const errorClass = (err: unknown): string =>
  err instanceof Error ? err.constructor.name : typeof err;

function cleanFinding(f: EvalFinding): EvalFinding {
  return {
    ...f,
    file: dbText(f.file),
    title: dbText(f.title),
    rationale: dbText(f.rationale),
    drop_reason: f.drop_reason === null ? null : dbText(f.drop_reason),
  };
}

/**
 * Cost of the trials that returned. Unknown (null) when one of them used a model
 * without a price, or when none returned; what an errored trial cost is not known.
 */
function sumCost(trials: readonly EvalTrial[]): number | null {
  const returned = trials.filter((t) => t.error === null);
  if (returned.length === 0) return null;
  return returned.reduce<number | null>(
    (sum, t) => (sum === null || t.cost_usd === null ? null : sum + t.cost_usd),
    0,
  );
}

/**
 * Executes a stored run: case × trial, a few at a time. All inputs come from the
 * run's snapshot and configuration, so nothing edited or deleted meanwhile
 * reaches the model. Writes neither `agent_runs` nor `reviews`.
 *
 * Cancelling and deleting the agent go through the database: before each
 * execution the run must still be `running`.
 */
export class EvalRunExecutor {
  constructor(private readonly deps: EvalRunExecutorDeps) {}

  async execute(runId: string, logger?: EvalLogger): Promise<void> {
    const run = await this.deps.repo.loadForExecution(runId);
    if (!run) return;
    logger?.info(
      {
        runId,
        agentId: run.agentId,
        kind: run.kind,
        cases: run.snapshot.length,
        trials: run.trials,
      },
      'eval run started',
    );
    try {
      await this.executeRun(run, logger);
    } catch (err) {
      logger?.error({ runId, agentId: run.agentId, error: errorClass(err) }, 'eval run crashed');
      await this.deps.repo.failRun(runId, errorText(err));
    }
  }

  private async executeRun(run: RunExecutionInput, logger?: EvalLogger): Promise<void> {
    const { repo } = this.deps;
    const queue = new PQueue({ concurrency: EVAL_CONCURRENCY });
    let stopped = false;

    const runCase = async (item: EvalCaseSnapshot): Promise<CaseOutcome | null> => {
      const outcomes = await Promise.all(
        Array.from({ length: run.trials }, (_, index) =>
          queue.add(
            async (): Promise<TrialOutcome | null> => {
              if (stopped || !(await repo.isRunning(run.id))) {
                stopped = true;
                return null;
              }
              const outcome = await this.runTrial(run, item, index, logger);
              await repo.addProgress(run.id);
              return outcome;
            },
            { throwOnTimeout: true },
          ),
        ),
      );
      // A case without all its trials has no result.
      const done = outcomes.filter((o): o is TrialOutcome => o !== null);
      if (done.length < run.trials) return null;

      const { status, counts } = scoreCase(done.map((o) => o.score));
      const trials = done.map((o) => o.trial);
      const error = trials.find((t) => t.error !== null)?.error ?? null;
      const stored = await repo.insertResult({
        ...counts,
        runId: run.id,
        caseId: item.id,
        caseName: item.name,
        contentHash: item.content_hash,
        status,
        trials,
        error,
        durationMs: trials.reduce((sum, t) => sum + t.duration_ms, 0),
        costUsd: sumCost(trials),
      });
      if (!stored) {
        stopped = true;
        return null;
      }
      return { status, counts, error, trials };
    };

    // allSettled, not all: after a failure no execution may outlive this call.
    const settled = await Promise.allSettled(
      run.snapshot.map((item) =>
        runCase(item).catch((err: unknown) => {
          stopped = true;
          throw err;
        }),
      ),
    );
    const failure = settled.find((s) => s.status === 'rejected');
    if (failure) throw failure.reason;

    const cases = settled
      .map((s) => (s.status === 'fulfilled' ? s.value : null))
      .filter((c): c is CaseOutcome => c !== null);
    const durationMs = Math.max(0, Date.now() - run.ranAt.getTime());
    const totals = toTotals(cases);
    const finished = !stopped && (await repo.finishRun(run.id, totals, durationMs));
    if (!finished) {
      logger?.info(
        { runId: run.id, agentId: run.agentId, status: 'stopped', durationMs },
        'eval run stopped: cancelled or deleted',
      );
      return;
    }
    logger?.info(
      {
        runId: run.id,
        agentId: run.agentId,
        status: totals.status,
        casesPassed: totals.casesPassed,
        casesScored: totals.casesScored,
        casesErrored: totals.casesErrored,
        invalidCitations: totals.invalidCitations,
        unlabelled: totals.unlabelled,
        durationMs,
        costUsd: totals.costUsd,
      },
      'eval run finished',
    );
  }

  /** One execution of the agent on one case. A failure is an outcome, not an exception. */
  private async runTrial(
    run: RunExecutionInput,
    item: EvalCaseSnapshot,
    index: number,
    logger?: EvalLogger,
  ): Promise<TrialOutcome> {
    const start = Date.now();
    const { config } = run;
    try {
      // Resolved here, so a missing key is the error of this trial.
      const llm = await this.deps.llm(config.provider);
      const { title, body } = item.input_meta;
      const skills = renderSkillsForPrompt(config.skills.map((s) => ({ ...s, enabled: true })));
      const outcome = await reviewPullRequest({
        systemPrompt: config.system_prompt,
        model: config.model,
        diff: parseCaseDiff(item.input_diff),
        llm,
        strategy: config.strategy as ReviewStrategy,
        task:
          `Review the pull request below. ${REVIEW_TASK_RULES}` +
          (title?.trim() ? `\n\n## PR title\n${wrapUntrusted('pr-title', title)}` : ''),
        ...(body?.trim() ? { prDescription: body } : {}),
        ...(skills.texts.length > 0 ? { skills: skills.texts } : {}),
        sessionId: `eval:${run.id}:${item.id}`,
      });
      const score = scoreTrial(item.expected_output, outcome.review.findings, outcome.dropped);
      return {
        score,
        trial: {
          index,
          passed: score.passed,
          findings: score.findings.map(cleanFinding),
          error: null,
          duration_ms: Date.now() - start,
          cost_usd: outcome.costUsd,
        },
      };
    } catch (err) {
      logger?.warn(
        { runId: run.id, caseId: item.id, trial: index, error: errorClass(err) },
        'eval trial errored',
      );
      return {
        score: null,
        trial: {
          index,
          passed: null,
          findings: [],
          error: errorText(err),
          duration_ms: Date.now() - start,
          cost_usd: null,
        },
      };
    }
  }
}

function toTotals(cases: readonly CaseOutcome[]): RunTotals {
  const errored = cases.filter((c) => c.status === 'errored');
  const scored = cases.filter((c) => c.status !== 'errored');
  const counts = sumCounts(scored.map((c) => c.counts));
  const metrics = poolMetrics([counts]);
  const status = runStatus(scored.length, errored.length);
  return {
    status,
    tp: counts.tp,
    fp: counts.fp,
    fn: counts.fn,
    invalidCitations: counts.dropped,
    unlabelled: counts.unlabelled,
    casesPassed: scored.filter((c) => c.status === 'passed').length,
    casesScored: scored.length,
    casesErrored: errored.length,
    recall: metrics.recall,
    precision: metrics.precision,
    citationAccuracy: metrics.citation_accuracy,
    costUsd: sumCost(cases.flatMap((c) => c.trials)),
    error: status === 'failed' ? (errored[0]?.error ?? null) : null,
  };
}
