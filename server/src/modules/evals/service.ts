import type {
  EvalAgentDashboard,
  EvalCase,
  EvalCaseInput,
  EvalCaseResult,
  EvalCaseSummary,
  EvalComparison,
  EvalDashboard,
  EvalExpectation,
  EvalRunDetail,
  EvalRunInput,
  EvalRunRecord,
} from '@devdigest/shared';
import { ConflictError, NotFoundError, ValidationError } from '../../platform/errors.js';
import type { EvalCaseRow } from '../../db/rows.js';
import { compareResults, diffConfig } from './comparison.js';
import { MAX_ACTIVE_CASES, RECENT_RUNS_LIMIT } from './constants.js';
import { DIFF_LIMIT_MESSAGE, fileDiffFromPatch, isDiffTooLarge, validateCase } from './diff.js';
import {
  caseToDto,
  caseToSummaryDto,
  dropAlerts,
  resultToDto,
  runDeltas,
  runToDto,
  toTrend,
} from './helpers.js';
import { dbText } from './db-text.js';
import type { CaseRejection, CaseValues, EvalsRepository } from './repository.js';
import { EvalRunExecutor } from './run-executor.js';
import type { EvalLlmResolver, EvalLogger, EvalReviewReads, RunSummaryRow } from './types.js';

export interface EvalsServiceDeps {
  repo: EvalsRepository;
  reviews: EvalReviewReads;
  llm: EvalLlmResolver;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const LIMIT_MESSAGE = `The agent already has the maximum of ${MAX_ACTIVE_CASES} active eval cases`;
const STALE_FINDING_MESSAGE = 'finding no longer matches the PR diff';

/**
 * Agent evals (SPEC-04): cases, runs over frozen inputs, history, comparison
 * and dashboards. Only agents own cases; metrics are computed in code.
 */
export class EvalsService {
  private readonly executor: EvalRunExecutor;

  constructor(private readonly deps: EvalsServiceDeps) {
    this.executor = new EvalRunExecutor({ repo: deps.repo, llm: deps.llm });
  }

  // ---- cases --------------------------------------------------------------

  /** Turn an accepted (must find) or dismissed (must not flag) finding into a case. */
  async createCaseFromFinding(workspaceId: string, findingId: string): Promise<EvalCase> {
    const { repo, reviews } = this.deps;
    const { finding, review, pull } = await this.requireFinding(workspaceId, findingId);

    // First: the case stays as it is, whatever happened to the finding since.
    const existing = await repo.getCaseByFinding(workspaceId, findingId);
    if (existing) return this.withLastResult(existing);

    if (!finding.acceptedAt && !finding.dismissedAt) {
      throw new ConflictError('accept or dismiss the finding first');
    }
    if (!review.agentId || !(await repo.getAgent(workspaceId, review.agentId))) {
      throw new ConflictError('agent not found');
    }

    const file = (await reviews.getPrFiles(pull.id)).find((f) => f.path === finding.file);
    if (!file?.patch) throw new ConflictError(STALE_FINDING_MESSAGE);
    const diff = fileDiffFromPatch(file.path, file.patch);
    if (isDiffTooLarge(diff)) throw new ConflictError(DIFF_LIMIT_MESSAGE);
    // Models sometimes swap the lines or start at 0.
    const range = {
      file: finding.file,
      start_line: Math.max(1, Math.min(finding.startLine, finding.endLine)),
      end_line: Math.max(1, finding.startLine, finding.endLine),
    };
    const expectation: EvalExpectation = finding.acceptedAt
      ? { type: 'must_find', ...range }
      : { type: 'must_not_flag', ...range };
    if (validateCase(diff, expectation)) throw new ConflictError(STALE_FINDING_MESSAGE);

    const row = await repo.insertFromFinding(
      workspaceId,
      review.agentId,
      findingId,
      finding.acceptedAt ? 'active' : 'draft',
      {
        name: finding.title.trim() || finding.file,
        notes: null,
        input_diff: diff,
        input_meta: { title: pull.title, body: pull.body },
        expected_output: expectation,
      },
    );
    if (row === 'agent_not_found') throw new ConflictError('agent not found');
    return this.withLastResult(this.accepted(row));
  }

  async listCases(workspaceId: string, agentId: string): Promise<EvalCaseSummary[]> {
    await this.requireAgent(workspaceId, agentId);
    const rows = await this.deps.repo.listCases(workspaceId, agentId);
    const last = await this.deps.repo.lastResults(rows.map((r) => r.id));
    return rows.map((r) => caseToSummaryDto(r, last.get(r.id)));
  }

  async getCase(workspaceId: string, caseId: string): Promise<EvalCase> {
    return this.withLastResult(await this.requireCase(workspaceId, caseId));
  }

  /** A hand-written case is active at once. */
  async createCase(workspaceId: string, agentId: string, input: EvalCaseInput): Promise<EvalCase> {
    const row = await this.deps.repo.insertCase(workspaceId, agentId, this.validated(input));
    return this.withLastResult(this.accepted(row));
  }

  async updateCase(workspaceId: string, caseId: string, input: EvalCaseInput): Promise<EvalCase> {
    const row = await this.deps.repo.updateCase(workspaceId, caseId, this.validated(input));
    if (!row) throw new NotFoundError('Eval case not found');
    return this.withLastResult(row);
  }

  async confirmCase(workspaceId: string, caseId: string): Promise<EvalCase> {
    const { ownerId } = await this.requireCase(workspaceId, caseId);
    const row = await this.deps.repo.confirmCase(workspaceId, ownerId, caseId);
    if (!row) throw new NotFoundError('Eval case not found');
    return this.withLastResult(this.accepted(row));
  }

  async deleteCase(workspaceId: string, caseId: string): Promise<{ ok: true }> {
    if (!(await this.deps.repo.deleteCase(workspaceId, caseId))) {
      throw new NotFoundError('Eval case not found');
    }
    return { ok: true };
  }

  // ---- running ------------------------------------------------------------

  /** Returns as soon as the run is stored; the executions go on in the background. */
  async startRun(
    workspaceId: string,
    agentId: string,
    input: EvalRunInput,
    logger?: EvalLogger,
  ): Promise<EvalRunRecord> {
    const started = await this.deps.repo.startSetRun(workspaceId, agentId, input.trials);
    if (started === 'agent_not_found') throw new NotFoundError('Agent not found');
    if (started === 'no_cases') throw new ConflictError('no active cases');
    if (started === 'in_progress') throw new ConflictError('an eval run is already in progress');

    const record = await this.requireRun(workspaceId, started.runId);
    this.runInBackground(started.runId, logger);
    return runToDto(record);
  }

  /** One case, one trial, with the agent's current configuration; waits for the model. */
  async runCase(workspaceId: string, caseId: string, logger?: EvalLogger): Promise<EvalCaseResult> {
    const { repo } = this.deps;
    const { ownerId } = await this.requireCase(workspaceId, caseId);
    const started = await repo.startSingleRun(workspaceId, ownerId, caseId);
    if (started === 'agent_not_found') throw new NotFoundError('Agent not found');
    if (started === 'case_not_found') throw new NotFoundError('Eval case not found');
    await this.executor.execute(started.runId, logger);
    const [result] = await repo.fullResults(started.runId);
    if (!result) throw new NotFoundError('The eval case was deleted or its run did not finish');
    const hashes = await repo.contentHashes([caseId]);
    return resultToDto(result, hashes.get(caseId) ?? null);
  }

  async cancelRun(workspaceId: string, runId: string): Promise<EvalRunRecord> {
    await this.deps.repo.cancelRun(workspaceId, runId);
    return runToDto(await this.requireRun(workspaceId, runId));
  }

  /** On boot: runs left in progress by an earlier process. */
  async reapStaleRuns(): Promise<number> {
    return this.deps.repo.reapStaleRuns();
  }

  // ---- reading runs -------------------------------------------------------

  async listRuns(workspaceId: string, agentId: string, days?: number): Promise<EvalRunRecord[]> {
    await this.requireAgent(workspaceId, agentId);
    const rows = await this.deps.repo.listRuns(workspaceId, agentId, since(days));
    return rows.map(runToDto);
  }

  async getRun(workspaceId: string, runId: string): Promise<EvalRunDetail> {
    const { repo } = this.deps;
    const run = await this.requireRun(workspaceId, runId);
    const config = await repo.getRunConfig(runId);
    const results = await repo.fullResults(runId);
    if (!config) throw new NotFoundError('Eval run not found');
    const hashes = await repo.contentHashes(results.map((r) => r.result.caseId));
    return {
      ...runToDto(run),
      config,
      results: results.map((r) => resultToDto(r, hashes.get(r.result.caseId) ?? null)),
    };
  }

  /** The older run is the base, whatever the order of the ids. */
  async compare(workspaceId: string, firstId: string, secondId: string): Promise<EvalComparison> {
    const { repo } = this.deps;
    const first = await this.requireRun(workspaceId, firstId);
    const second = await this.requireRun(workspaceId, secondId);
    if (first.agentId !== second.agentId) {
      throw new ConflictError('only runs of the same agent can be compared');
    }
    const isFinished = (r: RunSummaryRow) => r.status === 'completed' || r.status === 'partial';
    if (![first, second].every(isFinished)) {
      throw new ConflictError('only completed or partial runs can be compared');
    }
    const [base, target] = first.ranAt <= second.ranAt ? [first, second] : [second, first];
    const [baseConfig, targetConfig, baseResults, targetResults] = await Promise.all([
      repo.getRunConfig(base.id),
      repo.getRunConfig(target.id),
      repo.resultSummaries(base.id),
      repo.resultSummaries(target.id),
    ]);
    if (!baseConfig || !targetConfig) throw new NotFoundError('Eval run not found');
    return {
      base: runToDto(base),
      target: runToDto(target),
      dataset_mismatch: base.datasetVersion !== target.datasetVersion,
      ...compareResults(baseResults, targetResults),
      cost_delta_usd:
        base.costUsd === null || target.costUsd === null ? null : target.costUsd - base.costUsd,
      base_prompt: baseConfig.system_prompt,
      target_prompt: targetConfig.system_prompt,
      config_changes: diffConfig(baseConfig, targetConfig),
    };
  }

  /** The period limits only the history and the trend, not the latest run and its deltas. */
  async agentDashboard(
    workspaceId: string,
    agentId: string,
    days: number,
  ): Promise<EvalAgentDashboard> {
    const { repo } = this.deps;
    const agent = await this.requireAgent(workspaceId, agentId);
    const [active, runRows, running, latest, latestCompleted] = await Promise.all([
      repo.countActiveCases(workspaceId, agentId),
      repo.listRuns(workspaceId, agentId, since(days)),
      repo.newestRun(workspaceId, agentId, ['running']),
      repo.newestRun(workspaceId, agentId, ['completed', 'partial']),
      repo.newestRun(workspaceId, agentId, ['completed']),
    ]);
    const previous = latestCompleted
      ? await repo.newestRun(workspaceId, agentId, ['completed'], {
          ranAt: latestCompleted.ranAt,
          datasetVersion: latestCompleted.datasetVersion ?? 0,
        })
      : undefined;
    const dto = (row: RunSummaryRow | undefined) => (row ? runToDto(row) : null);
    const runs = runRows.map(runToDto);
    return {
      agent: {
        id: agent.id,
        name: agent.name,
        provider: agent.provider,
        model: agent.model,
        enabled: agent.enabled,
      },
      active_cases: active.get(agentId) ?? 0,
      running: dto(running),
      latest: dto(latest),
      deltas_pp: runDeltas(dto(latest), dto(previous)),
      alerts: dropAlerts(dto(latestCompleted), dto(previous)),
      trend: toTrend(runs),
      runs,
    };
  }

  async dashboard(workspaceId: string): Promise<EvalDashboard> {
    const { repo } = this.deps;
    const [agents, running, latest, series, recent] = await Promise.all([
      repo.listAgents(workspaceId),
      repo.runningAgentIds(workspaceId),
      repo.latestRunPerAgent(workspaceId),
      repo.recallSeries(workspaceId),
      repo.recentRuns(workspaceId, RECENT_RUNS_LIMIT),
    ]);
    const activeByAgent = await Promise.all(
      agents.map(async (a) => (await repo.countActiveCases(workspaceId, a.id)).get(a.id) ?? 0),
    );
    return {
      agents: agents.map((a, i) => {
        const run = latest.get(a.id);
        return {
          agent_id: a.id,
          name: a.name,
          model: a.model,
          enabled: a.enabled,
          active_cases: activeByAgent[i]!,
          running: running.has(a.id),
          latest: run ? runToDto(run) : null,
          recall_series: series
            .filter((p) => p.agentId === a.id && p.datasetVersion === run?.datasetVersion)
            .map((p) => p.recall),
        };
      }),
      recent_runs: recent.map(runToDto),
    };
  }

  // ---- internals ----------------------------------------------------------

  private async requireAgent(workspaceId: string, agentId: string) {
    const agent = await this.deps.repo.getAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  private async requireFinding(workspaceId: string, findingId: string) {
    const ctx = await this.deps.reviews.findingContext(findingId);
    if (!ctx || ctx.pull.workspaceId !== workspaceId) throw new NotFoundError('Finding not found');
    return ctx;
  }

  private async requireCase(workspaceId: string, caseId: string): Promise<EvalCaseRow> {
    const row = await this.deps.repo.getCase(workspaceId, caseId);
    if (!row) throw new NotFoundError('Eval case not found');
    return row;
  }

  private async requireRun(workspaceId: string, runId: string): Promise<RunSummaryRow> {
    const row = await this.deps.repo.getRun(workspaceId, runId);
    if (!row) throw new NotFoundError('Eval run not found');
    return row;
  }

  /** Fire and forget: the executor records its own failures on the run. */
  private runInBackground(runId: string, logger?: EvalLogger): void {
    void this.executor.execute(runId, logger);
  }

  private accepted(row: EvalCaseRow | CaseRejection): EvalCaseRow {
    if (row === 'agent_not_found') throw new NotFoundError('Agent not found');
    if (row === 'limit') throw new ConflictError(LIMIT_MESSAGE);
    return row;
  }

  private async withLastResult(row: EvalCaseRow): Promise<EvalCase> {
    return caseToDto(row, await this.deps.repo.lastFullResult(row.id));
  }

  private validated(input: EvalCaseInput): CaseValues {
    const { title, body } = input.input_meta;
    const expected = input.expected_output;
    const values: CaseValues = {
      name: dbText(input.name),
      notes: input.notes === null ? null : dbText(input.notes),
      input_diff: dbText(input.input_diff),
      input_meta: {
        title: title === null ? null : dbText(title),
        body: body === null ? null : dbText(body),
      },
      expected_output:
        'whole_diff' in expected ? expected : { ...expected, file: dbText(expected.file) },
    };
    const problem = validateCase(values.input_diff, values.expected_output);
    if (problem) throw new ValidationError(problem.message, { field: problem.field });
    return values;
  }
}

/** Start of the history window; no window means the whole history. */
function since(days?: number): Date | undefined {
  return days ? new Date(Date.now() - days * DAY_MS) : undefined;
}
