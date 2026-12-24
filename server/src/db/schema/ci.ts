import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { agents } from './agents';
import { pullRequests } from './pulls';
import { agentRuns } from './runs';
import type { CiPostAs, CiTrigger } from '../../vendor/shared/contracts/eval-ci';

// ============================================================ Export to CI (SPEC-06)

/** One agent exported to one target repository; a re-export replaces its settings. */
export const ciInstallations = pgTable(
  'ci_installations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    /** "owner/name" of the target repository. */
    repo: text('repo').notNull(),
    targetType: text('target_type', { enum: ['gha', 'circle', 'jenkins', 'cli'] }).notNull(),
    /** File-safe agent name; kept across renames so the manifest path and check name stay. */
    slug: text('slug').notNull(),
    /** pending = exported; active = a sync found the manifest on the default branch. */
    state: text('state', { enum: ['pending', 'active'] }).notNull().default('pending'),
    agentVersion: integer('agent_version').notNull(),
    workflowVersion: integer('workflow_version').notNull(),
    triggers: jsonb('triggers').$type<CiTrigger[]>().notNull(),
    postAs: text('post_as', { enum: ['github_review', 'pr_comment', 'none'] })
      .$type<CiPostAs>()
      .notNull(),
    /** The last setup PR; null for a zip export. */
    prUrl: text('pr_url'),
    /** SHA-256 of the agent's own exported files (manifest, skills, memory). */
    bundleHash: text('bundle_hash').notNull(),
    /** Runner and workflow are shared per repository, so every row of a repository holds the same two. */
    runnerHash: text('runner_hash').notNull(),
    workflowHash: text('workflow_hash').notNull(),
    /** "<runId>:<attempt>" of workflow runs a sync has finished with, newest 300. */
    settledRuns: jsonb('settled_runs').$type<string[]>().notNull().default([]),
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    agentRepoUq: uniqueIndex('ci_installations_agent_repo_uq').on(t.agentId, t.repo),
    slugUq: uniqueIndex('ci_installations_slug_uq').on(t.workspaceId, t.repo, t.slug),
  }),
);

/** One review job of an installed agent, read from GitHub. Outlives its agent and installation. */
export const ciRuns = pgTable(
  'ci_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, {
      onDelete: 'set null',
    }),
    repo: text('repo').notNull(),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    agentName: text('agent_name').notNull(),
    agentSlug: text('agent_slug').notNull(),
    /** Only a verified result has an `agent_runs` row. */
    agentRunId: uuid('agent_run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    /** Set only when the PR is imported. */
    prId: uuid('pr_id').references(() => pullRequests.id, { onDelete: 'set null' }),
    prNumber: integer('pr_number'),
    headSha: text('head_sha'),
    workflowRunId: bigint('workflow_run_id', { mode: 'number' }).notNull(),
    runAttempt: integer('run_attempt').notNull(),
    ranAt: timestamp('ran_at', { withTimezone: true }),
    status: text('status', { enum: ['succeeded', 'failed', 'no_findings', 'running'] }).notNull(),
    verdict: text('verdict', { enum: ['request_changes', 'approve', 'comment'] }),
    failureReason: text('failure_reason'),
    findingsCount: integer('findings_count'),
    critical: integer('critical'),
    warning: integer('warning'),
    suggestion: integer('suggestion'),
    blockers: integer('blockers'),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
    /** The GitHub job page. */
    githubUrl: text('github_url'),
    /** Always 'ci'. */
    source: text('source'),
  },
  (t) => ({
    runUq: uniqueIndex('ci_runs_run_uq').on(
      t.workspaceId,
      t.repo,
      t.workflowRunId,
      t.runAttempt,
      t.agentSlug,
    ),
    agentRunUq: uniqueIndex('ci_runs_agent_run_uq').on(t.agentRunId),
    wsRanAtIdx: index('ci_runs_ws_ran_at_idx').on(t.workspaceId, t.ranAt),
    installationIdx: index('ci_runs_installation_idx').on(t.ciInstallationId),
    agentIdx: index('ci_runs_agent_idx').on(t.agentId),
    prIdx: index('ci_runs_pr_idx').on(t.prId),
  }),
);
