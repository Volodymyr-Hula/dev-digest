import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { agents } from './agents';
import { findings } from './reviews';
import type {
  EvalExpectation,
  EvalInputMeta,
  EvalRunConfig,
  EvalTrial,
} from '../../vendor/shared/contracts/eval';

// ============================================================ Eval / Conformance / Compose

/** One case as a run captured it at its start; later edits do not reach the run. */
export interface EvalCaseSnapshot {
  id: string;
  name: string;
  content_hash: string;
  input_diff: string;
  input_meta: EvalInputMeta;
  expected_output: EvalExpectation;
}

/**
 * One frozen diff with exactly one expectation (SPEC-04). `owner_id` is
 * polymorphic and has no FK: `AgentsRepository.deleteById` deletes the cases.
 */
export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    status: text('status', { enum: ['draft', 'active'] }).notNull().default('draft'),
    /** The finding the case was made from; the case outlives it. */
    sourceFindingId: uuid('source_finding_id').references(() => findings.id, {
      onDelete: 'set null',
    }),
    inputDiff: text('input_diff').notNull(),
    /** Unused: the agent gets only the diff and the PR text. */
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta').$type<EvalInputMeta>().notNull(),
    expectedOutput: jsonb('expected_output').$type<EvalExpectation>().notNull(),
    notes: text('notes'),
    /** Hash of diff + PR text + expectation; tells whether a result is stale without reading diffs. */
    contentHash: text('content_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    ownerIdx: index('eval_cases_owner_idx').on(t.ownerKind, t.ownerId),
    sourceFindingUq: uniqueIndex('eval_cases_source_finding_uq').on(t.sourceFindingId),
  }),
);

/**
 * One run over a frozen set of cases (`set`) or of one case (`single`).
 * `snapshot` + `config` are everything the executor reads; together they can be
 * 20 MB, so list queries must name their columns.
 */
export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['set', 'single'] }).notNull(),
    status: text('status', {
      enum: ['running', 'completed', 'partial', 'failed', 'cancelled'],
    }).notNull(),
    ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
    agentVersion: integer('agent_version').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    config: jsonb('config').$type<EvalRunConfig>().notNull(),
    snapshot: jsonb('snapshot').$type<EvalCaseSnapshot[]>().notNull(),
    skillsHash: text('skills_hash').notNull(),
    skillsChanged: boolean('skills_changed').notNull().default(false),
    /** Order-independent hash of the case contents; same hash = same version. */
    datasetFingerprint: text('dataset_fingerprint').notNull(),
    /** Per agent, from 1; null for a single-case run. */
    datasetVersion: integer('dataset_version'),
    trials: integer('trials').notNull(),
    executionsDone: integer('executions_done').notNull().default(0),
    executionsTotal: integer('executions_total').notNull(),
    tp: integer('tp').notNull().default(0),
    fp: integer('fp').notNull().default(0),
    fn: integer('fn').notNull().default(0),
    invalidCitations: integer('invalid_citations').notNull().default(0),
    unlabelled: integer('unlabelled').notNull().default(0),
    casesPassed: integer('cases_passed').notNull().default(0),
    casesScored: integer('cases_scored').notNull().default(0),
    casesErrored: integer('cases_errored').notNull().default(0),
    casesTotal: integer('cases_total').notNull().default(0),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    citationAccuracy: doublePrecision('citation_accuracy'),
    durationMs: integer('duration_ms'),
    costUsd: doublePrecision('cost_usd'),
    error: text('error'),
  },
  (t) => ({
    /** One set run in progress per agent (backstop of the agent row lock). */
    oneActiveUq: uniqueIndex('eval_runs_one_active_uq')
      .on(t.agentId)
      .where(sql`${t.status} = 'running' and ${t.kind} = 'set'`),
    agentRanAtIdx: index('eval_runs_agent_ran_at_idx').on(t.agentId, t.ranAt.desc()),
    workspaceRanAtIdx: index('eval_runs_workspace_ran_at_idx').on(t.workspaceId, t.ranAt.desc()),
  }),
);

/** Result of one case in one run, written once when its last trial settles. */
export const evalRunResults = pgTable(
  'eval_run_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    /** No FK on purpose: results outlive a deleted case. */
    caseId: uuid('case_id').notNull(),
    caseName: text('case_name').notNull(),
    contentHash: text('content_hash').notNull(),
    status: text('status', { enum: ['passed', 'failed', 'errored'] }).notNull(),
    tp: integer('tp').notNull().default(0),
    fp: integer('fp').notNull().default(0),
    fn: integer('fn').notNull().default(0),
    unlabelled: integer('unlabelled').notNull().default(0),
    /** Findings kept / dropped by the grounding gate, summed over trials. */
    kept: integer('kept').notNull().default(0),
    dropped: integer('dropped').notNull().default(0),
    trials: jsonb('trials').$type<EvalTrial[]>().notNull(),
    error: text('error'),
    durationMs: integer('duration_ms').notNull(),
    costUsd: doublePrecision('cost_usd'),
    finishedAt: timestamp('finished_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    runCaseUq: uniqueIndex('eval_run_results_run_case_uq').on(t.runId, t.caseId),
    caseFinishedIdx: index('eval_run_results_case_finished_idx').on(t.caseId, t.finishedAt.desc()),
  }),
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
