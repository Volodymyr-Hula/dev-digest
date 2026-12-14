import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, max, ne, sql } from 'drizzle-orm';
import type { EvalCaseStatus, EvalRunConfig } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { AgentRow, EvalRunRow } from '../../db/rows.js';
import { INTERRUPTED_ERROR, MAX_ACTIVE_CASES, RECALL_SERIES_LENGTH } from './constants.js';
import { caseContentHash, datasetFingerprint, skillsHash } from './fingerprint.js';
import type {
  CaseContent,
  CaseSummaryRow,
  EvalCaseRow,
  EvalCaseSnapshot,
  FullResultRow,
  LastResultRow,
  NewResult,
  ResultSummaryRow,
  RunExecutionInput,
  RunSummaryRow,
  RunTotals,
} from './types.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface CaseValues extends CaseContent {
  name: string;
  notes: string | null;
}

/** Why a write that needs the agent lock did not happen. */
export type CaseRejection = 'agent_not_found' | 'limit';
export type SetRunRejection = 'agent_not_found' | 'in_progress' | 'no_cases';

const ONE_ACTIVE_INDEX = 'eval_runs_one_active_uq';

/** Does the (possibly Drizzle-wrapped) error carry this PostgreSQL code? */
function hasPgCode(err: unknown, code: string, constraint?: string): boolean {
  type PgError = { code?: string; constraint_name?: string; cause?: unknown };
  for (let cur = err as PgError | undefined; cur; cur = cur.cause as PgError | undefined) {
    if (cur.code === code && (!constraint || cur.constraint_name === constraint)) return true;
  }
  return false;
}

// Explicit columns: `snapshot`, `config`, `trials` and case diffs can be 20 MB
// together, so only the reads that need them select them.

const runColumns = {
  id: t.evalRuns.id,
  agentId: t.evalRuns.agentId,
  agentName: t.agents.name,
  kind: t.evalRuns.kind,
  status: t.evalRuns.status,
  ranAt: t.evalRuns.ranAt,
  agentVersion: t.evalRuns.agentVersion,
  provider: t.evalRuns.provider,
  model: t.evalRuns.model,
  skillsChanged: t.evalRuns.skillsChanged,
  datasetVersion: t.evalRuns.datasetVersion,
  trials: t.evalRuns.trials,
  executionsDone: t.evalRuns.executionsDone,
  executionsTotal: t.evalRuns.executionsTotal,
  invalidCitations: t.evalRuns.invalidCitations,
  unlabelled: t.evalRuns.unlabelled,
  casesPassed: t.evalRuns.casesPassed,
  casesScored: t.evalRuns.casesScored,
  casesErrored: t.evalRuns.casesErrored,
  casesTotal: t.evalRuns.casesTotal,
  recall: t.evalRuns.recall,
  precision: t.evalRuns.precision,
  citationAccuracy: t.evalRuns.citationAccuracy,
  durationMs: t.evalRuns.durationMs,
  costUsd: t.evalRuns.costUsd,
  error: t.evalRuns.error,
};

const resultColumns = {
  runId: t.evalRunResults.runId,
  caseId: t.evalRunResults.caseId,
  caseName: t.evalRunResults.caseName,
  contentHash: t.evalRunResults.contentHash,
  status: t.evalRunResults.status,
  tp: t.evalRunResults.tp,
  fp: t.evalRunResults.fp,
  fn: t.evalRunResults.fn,
  unlabelled: t.evalRunResults.unlabelled,
  kept: t.evalRunResults.kept,
  dropped: t.evalRunResults.dropped,
  error: t.evalRunResults.error,
  durationMs: t.evalRunResults.durationMs,
  costUsd: t.evalRunResults.costUsd,
  finishedAt: t.evalRunResults.finishedAt,
};

const caseSummaryColumns = {
  id: t.evalCases.id,
  workspaceId: t.evalCases.workspaceId,
  ownerKind: t.evalCases.ownerKind,
  ownerId: t.evalCases.ownerId,
  name: t.evalCases.name,
  status: t.evalCases.status,
  sourceFindingId: t.evalCases.sourceFindingId,
  expectedOutput: t.evalCases.expectedOutput,
  contentHash: t.evalCases.contentHash,
  createdAt: t.evalCases.createdAt,
  updatedAt: t.evalCases.updatedAt,
};

/** Runs that have metrics. */
const SCORED = ['completed', 'partial'] as const;

const agentCases = (workspaceId: string, agentId: string) =>
  and(
    eq(t.evalCases.workspaceId, workspaceId),
    eq(t.evalCases.ownerKind, 'agent'),
    eq(t.evalCases.ownerId, agentId),
  );

const setRuns = (workspaceId: string) =>
  and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.kind, 'set'));

const contentValues = (values: CaseValues) => ({
  name: values.name,
  notes: values.notes,
  inputDiff: values.input_diff,
  inputMeta: values.input_meta,
  expectedOutput: values.expected_output,
  contentHash: caseContentHash(values),
});

/**
 * Evals data access: `eval_cases`, `eval_runs`, `eval_run_results`, plus reads
 * of the agent and its skills that must happen in the same transaction as the
 * run they configure.
 *
 * Every write that depends on "the agent's active cases" or "the agent's runs"
 * locks the agent row first. That serialises two starts (so a dataset version
 * cannot be assigned twice), keeps the case limit exact under parallel requests
 * and keeps the agent deletion from leaving cases behind.
 */
export class EvalsRepository {
  constructor(private readonly db: Db) {}

  // ---- agents -------------------------------------------------------------

  async getAgent(workspaceId: string, agentId: string): Promise<AgentRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
    return row;
  }

  async listAgents(
    workspaceId: string,
  ): Promise<Pick<AgentRow, 'id' | 'name' | 'model' | 'enabled'>[]> {
    return this.db
      .select({
        id: t.agents.id,
        name: t.agents.name,
        model: t.agents.model,
        enabled: t.agents.enabled,
      })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId))
      .orderBy(asc(t.agents.name), asc(t.agents.id));
  }

  private async lockAgent(
    tx: Tx,
    workspaceId: string,
    agentId: string,
  ): Promise<AgentRow | undefined> {
    const [row] = await tx
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)))
      .for('no key update');
    return row;
  }

  // ---- cases --------------------------------------------------------------

  /** Newest first, without diffs. */
  async listCases(workspaceId: string, agentId: string): Promise<CaseSummaryRow[]> {
    return this.db
      .select(caseSummaryColumns)
      .from(t.evalCases)
      .where(agentCases(workspaceId, agentId))
      .orderBy(desc(t.evalCases.createdAt), desc(t.evalCases.id));
  }

  async getCase(workspaceId: string, caseId: string): Promise<EvalCaseRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.id, caseId)));
    return row;
  }

  async getCaseByFinding(
    workspaceId: string,
    findingId: string,
  ): Promise<EvalCaseRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.evalCases)
      .where(
        and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.sourceFindingId, findingId)),
      );
    return row;
  }

  private async countActive(tx: Tx, workspaceId: string, agentId: string): Promise<number> {
    const [row] = await tx
      .select({ n: count() })
      .from(t.evalCases)
      .where(and(agentCases(workspaceId, agentId), eq(t.evalCases.status, 'active')));
    return row!.n;
  }

  async insertCase(
    workspaceId: string,
    agentId: string,
    values: CaseValues,
  ): Promise<EvalCaseRow | CaseRejection> {
    return this.db.transaction(async (tx) => {
      if (!(await this.lockAgent(tx, workspaceId, agentId))) return 'agent_not_found';
      if ((await this.countActive(tx, workspaceId, agentId)) >= MAX_ACTIVE_CASES) return 'limit';
      const [row] = await tx
        .insert(t.evalCases)
        .values({
          ...contentValues(values),
          workspaceId,
          ownerKind: 'agent',
          ownerId: agentId,
          status: 'active',
        })
        .returning();
      return row!;
    });
  }

  /**
   * The case of a finding: the existing one, or a new one. The unique index on
   * `source_finding_id` settles two parallel requests.
   */
  async insertFromFinding(
    workspaceId: string,
    agentId: string,
    findingId: string,
    status: EvalCaseStatus,
    values: CaseValues,
  ): Promise<EvalCaseRow | CaseRejection> {
    return this.db.transaction(async (tx) => {
      if (!(await this.lockAgent(tx, workspaceId, agentId))) return 'agent_not_found';
      const existing = () =>
        tx.select().from(t.evalCases).where(eq(t.evalCases.sourceFindingId, findingId));
      const [before] = await existing();
      if (before) return before;
      if (
        status === 'active' &&
        (await this.countActive(tx, workspaceId, agentId)) >= MAX_ACTIVE_CASES
      ) {
        return 'limit';
      }
      const [row] = await tx
        .insert(t.evalCases)
        .values({
          ...contentValues(values),
          workspaceId,
          ownerKind: 'agent',
          ownerId: agentId,
          status,
          sourceFindingId: findingId,
        })
        .onConflictDoNothing({ target: t.evalCases.sourceFindingId })
        .returning();
      return row ?? (await existing())[0]!;
    });
  }

  /** Replace the content; draft/active stays as it is. */
  async updateCase(
    workspaceId: string,
    caseId: string,
    values: CaseValues,
  ): Promise<EvalCaseRow | undefined> {
    const [row] = await this.db
      .update(t.evalCases)
      .set({ ...contentValues(values), updatedAt: new Date() })
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.id, caseId)))
      .returning();
    return row;
  }

  /** Make a draft active. Confirming an active case changes nothing. */
  async confirmCase(
    workspaceId: string,
    agentId: string,
    caseId: string,
  ): Promise<EvalCaseRow | CaseRejection | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await this.lockAgent(tx, workspaceId, agentId))) return 'agent_not_found';
      const scoped = and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.id, caseId));
      const [current] = await tx.select().from(t.evalCases).where(scoped);
      if (!current || current.status === 'active') return current;
      if ((await this.countActive(tx, workspaceId, agentId)) >= MAX_ACTIVE_CASES) return 'limit';
      const [row] = await tx
        .update(t.evalCases)
        .set({ status: 'active', updatedAt: new Date() })
        .where(scoped)
        .returning();
      return row;
    });
  }

  async deleteCase(workspaceId: string, caseId: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.id, caseId)))
      .returning({ id: t.evalCases.id });
    return rows.length > 0;
  }

  /** Newest result per case, from set and single runs that were not cancelled. */
  async lastResults(caseIds: string[]): Promise<Map<string, LastResultRow>> {
    if (caseIds.length === 0) return new Map();
    const rows = await this.db
      .selectDistinctOn([t.evalRunResults.caseId], { ...resultColumns, kind: t.evalRuns.kind })
      .from(t.evalRunResults)
      .innerJoin(t.evalRuns, eq(t.evalRunResults.runId, t.evalRuns.id))
      .where(and(inArray(t.evalRunResults.caseId, caseIds), ne(t.evalRuns.status, 'cancelled')))
      .orderBy(asc(t.evalRunResults.caseId), desc(t.evalRunResults.finishedAt));
    return new Map(rows.map((r) => [r.caseId, r]));
  }

  /** The newest result of one case with its trials and the content it ran on. */
  async lastFullResult(caseId: string): Promise<FullResultRow | undefined> {
    const [row] = await this.db
      .select({
        result: { ...resultColumns, trials: t.evalRunResults.trials },
        kind: t.evalRuns.kind,
        // Only this case's element leaves the database, not the whole snapshot.
        snapshot: sql<EvalCaseSnapshot>`(
          select e from jsonb_array_elements(${t.evalRuns.snapshot}) e
          where e->>'id' = ${t.evalRunResults.caseId}::text limit 1)`,
      })
      .from(t.evalRunResults)
      .innerJoin(t.evalRuns, eq(t.evalRunResults.runId, t.evalRuns.id))
      .where(and(eq(t.evalRunResults.caseId, caseId), ne(t.evalRuns.status, 'cancelled')))
      .orderBy(desc(t.evalRunResults.finishedAt))
      .limit(1);
    return row;
  }

  // ---- starting a run -----------------------------------------------------

  /** The configuration a run captures: the agent and its enabled skills in prompt order. */
  private async captureConfig(tx: Tx, agent: AgentRow): Promise<EvalRunConfig> {
    const skills = await tx
      .select({
        id: t.skills.id,
        name: t.skills.name,
        version: t.skills.version,
        body: t.skills.body,
        trusted: t.skills.trusted,
      })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .where(and(eq(t.agentSkills.agentId, agent.id), eq(t.skills.enabled, true)))
      .orderBy(asc(t.skills.name));
    return {
      provider: agent.provider,
      model: agent.model,
      strategy: agent.strategy,
      system_prompt: agent.systemPrompt,
      skills,
    };
  }

  private async insertRun(
    tx: Tx,
    agent: AgentRow,
    cases: EvalCaseRow[],
    values: Pick<EvalRunRow, 'kind' | 'trials'>,
  ): Promise<string> {
    const config = await this.captureConfig(tx, agent);
    const skills = skillsHash(config.skills);
    const fingerprint = datasetFingerprint(cases.map((c) => c.contentHash));

    let datasetVersion: number | null = null;
    let skillsChanged = false;
    if (values.kind === 'set') {
      const ofAgent = and(eq(t.evalRuns.agentId, agent.id), eq(t.evalRuns.kind, 'set'));
      const [same] = await tx
        .select({ version: t.evalRuns.datasetVersion })
        .from(t.evalRuns)
        .where(and(ofAgent, eq(t.evalRuns.datasetFingerprint, fingerprint)))
        .limit(1);
      const [highest] = await tx
        .select({ version: max(t.evalRuns.datasetVersion) })
        .from(t.evalRuns)
        .where(ofAgent);
      datasetVersion = same?.version ?? (highest?.version ?? 0) + 1;

      const [previous] = await tx
        .select({ agentVersion: t.evalRuns.agentVersion, skillsHash: t.evalRuns.skillsHash })
        .from(t.evalRuns)
        .where(ofAgent)
        .orderBy(desc(t.evalRuns.ranAt))
        .limit(1);
      skillsChanged =
        previous !== undefined &&
        previous.agentVersion === agent.version &&
        previous.skillsHash !== skills;
    }

    const [run] = await tx
      .insert(t.evalRuns)
      .values({
        ...values,
        workspaceId: agent.workspaceId,
        agentId: agent.id,
        status: 'running',
        // Not now(): that is the transaction's start, which can precede the lock.
        ranAt: new Date(),
        agentVersion: agent.version,
        provider: agent.provider,
        model: agent.model,
        config,
        snapshot: cases.map((c) => ({
          id: c.id,
          name: c.name,
          content_hash: c.contentHash,
          input_diff: c.inputDiff,
          input_meta: c.inputMeta,
          expected_output: c.expectedOutput,
        })),
        skillsHash: skills,
        skillsChanged,
        datasetFingerprint: fingerprint,
        datasetVersion,
        executionsTotal: cases.length * values.trials,
        casesTotal: cases.length,
      })
      .returning({ id: t.evalRuns.id });
    return run!.id;
  }

  /** Freeze all active cases and the agent's configuration into a new running set run. */
  async startSetRun(
    workspaceId: string,
    agentId: string,
    trials: number,
  ): Promise<{ runId: string } | SetRunRejection> {
    try {
      return await this.db.transaction(async (tx) => {
        const agent = await this.lockAgent(tx, workspaceId, agentId);
        if (!agent) return 'agent_not_found';
        const [running] = await tx
          .select({ id: t.evalRuns.id })
          .from(t.evalRuns)
          .where(
            and(
              eq(t.evalRuns.agentId, agentId),
              eq(t.evalRuns.kind, 'set'),
              eq(t.evalRuns.status, 'running'),
            ),
          );
        if (running) return 'in_progress';
        const cases = await tx
          .select()
          .from(t.evalCases)
          .where(and(agentCases(workspaceId, agentId), eq(t.evalCases.status, 'active')))
          .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
        if (cases.length === 0) return 'no_cases';
        return { runId: await this.insertRun(tx, agent, cases, { kind: 'set', trials }) };
      });
    } catch (err) {
      // Backstop of the lock: the partial unique index allows one running set run.
      if (hasPgCode(err, '23505', ONE_ACTIVE_INDEX)) return 'in_progress';
      throw err;
    }
  }

  /** One case, one trial, drafts included. Not blocked by a set run. */
  async startSingleRun(
    workspaceId: string,
    agentId: string,
    caseId: string,
  ): Promise<{ runId: string } | 'agent_not_found' | 'case_not_found'> {
    return this.db.transaction(async (tx) => {
      const agent = await this.lockAgent(tx, workspaceId, agentId);
      if (!agent) return 'agent_not_found';
      const [row] = await tx
        .select()
        .from(t.evalCases)
        .where(and(agentCases(workspaceId, agentId), eq(t.evalCases.id, caseId)));
      if (!row) return 'case_not_found';
      return { runId: await this.insertRun(tx, agent, [row], { kind: 'single', trials: 1 }) };
    });
  }

  // ---- executing a run ----------------------------------------------------

  async loadForExecution(runId: string): Promise<RunExecutionInput | undefined> {
    const [row] = await this.db
      .select({
        id: t.evalRuns.id,
        agentId: t.evalRuns.agentId,
        kind: t.evalRuns.kind,
        trials: t.evalRuns.trials,
        ranAt: t.evalRuns.ranAt,
        config: t.evalRuns.config,
        snapshot: t.evalRuns.snapshot,
      })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.id, runId));
    return row;
  }

  /** False once the run is cancelled, or gone together with its agent. */
  async isRunning(runId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
    return rows.length > 0;
  }

  async addProgress(runId: string): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({ executionsDone: sql`${t.evalRuns.executionsDone} + 1` })
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
  }

  /** False when the run no longer exists (its agent was deleted). */
  async insertResult(values: NewResult): Promise<boolean> {
    try {
      await this.db.insert(t.evalRunResults).values({ ...values, finishedAt: new Date() });
      return true;
    } catch (err) {
      if (hasPgCode(err, '23503')) return false;
      throw err;
    }
  }

  /** Write the totals. A run that is no longer `running` is left as it is (returns false). */
  async finishRun(runId: string, totals: RunTotals, durationMs: number): Promise<boolean> {
    const rows = await this.db
      .update(t.evalRuns)
      .set({ ...totals, durationMs })
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')))
      .returning({ id: t.evalRuns.id });
    return rows.length > 0;
  }

  /** The run stopped for a reason outside its cases (a crash of the executor). */
  async failRun(runId: string, error: string): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({ status: 'failed', error })
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
  }

  /** Cancel a set run in progress; a finished run stays as it is. */
  async cancelRun(workspaceId: string, runId: string): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({
        status: 'cancelled',
        durationMs: sql`greatest(0, extract(epoch from now() - ${t.evalRuns.ranAt}) * 1000)::int`,
      })
      .where(and(setRuns(workspaceId), eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
  }

  /** On boot every `running` run, set or single, belongs to a dead process. */
  async reapStaleRuns(): Promise<number> {
    const rows = await this.db
      .update(t.evalRuns)
      .set({ status: 'failed', error: INTERRUPTED_ERROR })
      .where(eq(t.evalRuns.status, 'running'))
      .returning({ id: t.evalRuns.id });
    return rows.length;
  }

  // ---- reading runs (set runs only) ---------------------------------------

  private runQuery() {
    return this.db
      .select(runColumns)
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.evalRuns.agentId, t.agents.id));
  }

  async getRun(workspaceId: string, runId: string): Promise<RunSummaryRow | undefined> {
    const [row] = await this.runQuery().where(and(setRuns(workspaceId), eq(t.evalRuns.id, runId)));
    return row;
  }

  /** The captured configuration; call it only for a run that `getRun` returned. */
  async getRunConfig(runId: string): Promise<EvalRunConfig | undefined> {
    const [row] = await this.db
      .select({ config: t.evalRuns.config })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.id, runId));
    return row?.config;
  }

  /** Results with trials and the case content of the run's own snapshot, in snapshot order. */
  async fullResults(runId: string): Promise<FullResultRow[]> {
    const run = await this.loadForExecution(runId);
    if (!run) return [];
    const rows = await this.db
      .select({ ...resultColumns, trials: t.evalRunResults.trials })
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, runId));
    const byCase = new Map(rows.map((r) => [r.caseId, r]));
    return run.snapshot.flatMap((snapshot) => {
      const result = byCase.get(snapshot.id);
      return result ? [{ result, kind: run.kind, snapshot }] : [];
    });
  }

  /** Current content hash of the cases that still exist. */
  async contentHashes(caseIds: string[]): Promise<Map<string, string>> {
    if (caseIds.length === 0) return new Map();
    const rows = await this.db
      .select({ id: t.evalCases.id, hash: t.evalCases.contentHash })
      .from(t.evalCases)
      .where(inArray(t.evalCases.id, caseIds));
    return new Map(rows.map((r) => [r.id, r.hash]));
  }

  async resultSummaries(runId: string): Promise<ResultSummaryRow[]> {
    return this.db
      .select(resultColumns)
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, runId))
      .orderBy(asc(t.evalRunResults.caseName), asc(t.evalRunResults.caseId));
  }

  /** An agent's set runs, newest first; `since` limits them by start time. */
  async listRuns(workspaceId: string, agentId: string, since?: Date): Promise<RunSummaryRow[]> {
    return this.runQuery()
      .where(
        and(
          setRuns(workspaceId),
          eq(t.evalRuns.agentId, agentId),
          since ? gte(t.evalRuns.ranAt, since) : undefined,
        ),
      )
      .orderBy(desc(t.evalRuns.ranAt));
  }

  /** The agent's newest set run with one of these statuses. */
  async newestRun(
    workspaceId: string,
    agentId: string,
    statuses: readonly EvalRunRow['status'][],
    earlierThan?: { ranAt: Date; datasetVersion: number },
  ): Promise<RunSummaryRow | undefined> {
    const [row] = await this.runQuery()
      .where(
        and(
          setRuns(workspaceId),
          eq(t.evalRuns.agentId, agentId),
          inArray(t.evalRuns.status, [...statuses]),
          earlierThan ? lt(t.evalRuns.ranAt, earlierThan.ranAt) : undefined,
          earlierThan ? eq(t.evalRuns.datasetVersion, earlierThan.datasetVersion) : undefined,
        ),
      )
      .orderBy(desc(t.evalRuns.ranAt))
      .limit(1);
    return row;
  }

  async countActiveCases(workspaceId: string, agentId?: string): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ agentId: t.evalCases.ownerId, n: count() })
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.status, 'active'),
          agentId ? eq(t.evalCases.ownerId, agentId) : undefined,
        ),
      )
      .groupBy(t.evalCases.ownerId);
    return new Map(rows.map((r) => [r.agentId, r.n]));
  }

  async recentRuns(workspaceId: string, limit: number): Promise<RunSummaryRow[]> {
    return this.runQuery()
      .where(setRuns(workspaceId))
      .orderBy(desc(t.evalRuns.ranAt))
      .limit(limit);
  }

  async runningAgentIds(workspaceId: string): Promise<Set<string>> {
    const rows = await this.db
      .select({ agentId: t.evalRuns.agentId })
      .from(t.evalRuns)
      .where(and(setRuns(workspaceId), eq(t.evalRuns.status, 'running')));
    return new Set(rows.map((r) => r.agentId));
  }

  /** The newest completed or partial set run of every agent that has one. */
  async latestRunPerAgent(workspaceId: string): Promise<Map<string, RunSummaryRow>> {
    const rows = await this.db
      .selectDistinctOn([t.evalRuns.agentId], runColumns)
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.evalRuns.agentId, t.agents.id))
      .where(and(setRuns(workspaceId), inArray(t.evalRuns.status, [...SCORED])))
      .orderBy(asc(t.evalRuns.agentId), desc(t.evalRuns.ranAt));
    return new Map(rows.map((r) => [r.agentId, r]));
  }

  /**
   * Recall of the last runs per agent and dataset version, oldest first. The
   * caller picks the version of the latest run, so a sparkline never joins
   * different case sets.
   */
  async recallSeries(
    workspaceId: string,
  ): Promise<{ agentId: string; datasetVersion: number | null; recall: number }[]> {
    const ranked = this.db
      .select({
        agentId: t.evalRuns.agentId,
        datasetVersion: t.evalRuns.datasetVersion,
        recall: t.evalRuns.recall,
        ranAt: t.evalRuns.ranAt,
        position: sql<number>`row_number() over (
          partition by ${t.evalRuns.agentId}, ${t.evalRuns.datasetVersion}
          order by ${t.evalRuns.ranAt} desc)`.as('position'),
      })
      .from(t.evalRuns)
      .where(
        and(
          setRuns(workspaceId),
          inArray(t.evalRuns.status, [...SCORED]),
          isNotNull(t.evalRuns.recall),
        ),
      )
      .as('ranked');
    const rows = await this.db
      .select({
        agentId: ranked.agentId,
        datasetVersion: ranked.datasetVersion,
        recall: ranked.recall,
      })
      .from(ranked)
      .where(sql`${ranked.position} <= ${RECALL_SERIES_LENGTH}`)
      .orderBy(asc(ranked.ranAt));
    return rows.map((r) => ({ ...r, recall: r.recall! }));
  }
}
