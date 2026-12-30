import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { RunSummary, RunTrace } from '@devdigest/shared';
import { INTERRUPTED_RUN_ERROR } from '../constants.js';

/** Statuses of a run that has not finished yet. */
const ACTIVE_STATUSES = ['queued', 'running'];

// ---- in-flight / history --------------------------------------------------

/** In-flight runs for a PR (queued or running) — the server-side source of
 *  truth for "which agents are running now". Joined with the agent name. */
export async function activeRunsForPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<{ run_id: string; agent_id: string | null; agent_name: string | null; ran_at: string | null }[]> {
  const rows = await db
    .select({
      id: t.agentRuns.id,
      agentId: t.agentRuns.agentId,
      ranAt: t.agentRuns.ranAt,
      agentName: t.agents.name,
      storedName: t.agentRuns.agentName,
    })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.prId, prId),
        eq(t.agentRuns.kind, 'review'),
        inArray(t.agentRuns.status, ACTIVE_STATUSES),
        eq(t.agentRuns.status, 'running'),
        eq(t.agentRuns.source, 'local'),
      ),
    );
  return rows.map((r) => ({
    run_id: r.id,
    agent_id: r.agentId,
    agent_name: r.agentName ?? r.storedName,
    ran_at: r.ranAt ? r.ranAt.toISOString() : null,
  }));
}

/** All runs for a PR (any status), newest first — the PR run history. */
export async function listRunsForPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<RunSummary[]> {
  const rows = await db
    .select({ run: t.agentRuns, agentName: t.agents.name })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.prId, prId),
        eq(t.agentRuns.kind, 'review'),
        eq(t.agentRuns.source, 'local'),
      ),
    )
    // Runs of one request share `ran_at`: the id keeps their order stable between polls.
    .orderBy(desc(t.agentRuns.ranAt), desc(t.agentRuns.id));
  return rows.map(({ run, agentName }) => ({
    run_id: run.id,
    agent_id: run.agentId,
    agent_name: agentName ?? run.agentName,
    provider: run.provider,
    model: run.model,
    status: run.status,
    error: run.error,
    duration_ms: run.durationMs,
    tokens_in: run.tokensIn,
    tokens_out: run.tokensOut,
    cost_usd: run.costUsd,
    findings_count: run.findingsCount,
    grounding: run.grounding,
    ran_at: run.ranAt ? run.ranAt.toISOString() : null,
    score: run.score,
    blockers: run.blockers,
  }));
}

/**
 * Delete one agent run (+ its trace via FK cascade) AND the review it produced.
 * Workspace-scoped. `reviews.run_id` has no FK to `agent_runs`, so the review
 * (and its findings, which DO cascade from `reviews`) must be removed explicitly
 * here — otherwise deleting a run from the timeline leaves its findings orphaned
 * in the Review Runs list below.
 */
export async function deleteAgentRun(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<boolean> {
  await db
    .delete(t.reviews)
    .where(and(eq(t.reviews.runId, runId), eq(t.reviews.workspaceId, workspaceId)));
  const rows = await db
    .delete(t.agentRuns)
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)))
    .returning({ id: t.agentRuns.id });
  return rows.length > 0;
}

/** Mark a queued or running run as cancelled (no-op if it already finished). */
export async function cancelRunIfActive(db: Db, runId: string): Promise<boolean> {
  const rows = await db
    .update(t.agentRuns)
    .set({ status: 'cancelled', finishedAt: new Date(), error: 'Cancelled by user' })
    .where(and(eq(t.agentRuns.id, runId), inArray(t.agentRuns.status, ACTIVE_STATUSES)))
    .returning({ id: t.agentRuns.id });
  return rows.length > 0;
}

/** On boot: any run still queued or running is orphaned (its process died /
 *  restarted), so mark it failed. No `finished_at`: the restart time is not
 *  when the run ended. */
export async function reapStaleRuns(db: Db): Promise<number> {
  const rows = await db
    .update(t.agentRuns)
    .set({ status: 'failed', error: INTERRUPTED_RUN_ERROR })
    .where(inArray(t.agentRuns.status, ACTIVE_STATUSES))
    .returning({ id: t.agentRuns.id });
  return rows.length;
}

// ---- observability: agent_runs + run_traces -------------------------------

/**
 * Create one `queued` agent_runs row per agent and, for `multi`, the parent row
 * that owns them, all in one transaction. `runIds` follow the order of `agents`.
 */
export async function createReviewRuns(
  db: Db,
  values: {
    workspaceId: string;
    prId: string;
    agents: { id: string; name: string; provider: string; model: string }[];
    multi: boolean;
  },
): Promise<{ multiAgentRunId: string | null; runIds: string[] }> {
  const { workspaceId, prId, agents, multi } = values;
  const runIds = agents.map(() => randomUUID());
  const multiAgentRunId = await db.transaction(async (tx) => {
    let parentId: string | null = null;
    if (multi) {
      const [parent] = await tx
        .insert(t.multiAgentRuns)
        .values({ workspaceId, prId })
        .returning({ id: t.multiAgentRuns.id });
      parentId = parent!.id;
    }
    // "All enabled" can resolve to no agent, and an empty insert is an error.
    if (agents.length > 0) {
      await tx.insert(t.agentRuns).values(
        agents.map((agent, i) => ({
          id: runIds[i]!,
          workspaceId,
          prId,
          agentId: agent.id,
          agentName: agent.name,
          provider: agent.provider,
          model: agent.model,
          multiAgentRunId: parentId,
          status: 'queued',
          source: 'local' as const,
        })),
      );
    }
    return parentId;
  });
  return { multiAgentRunId, runIds };
}

/** Move a queued run to `running`. False when it was cancelled or deleted. */
export async function claimQueuedRun(db: Db, runId: string): Promise<boolean> {
  const rows = await db
    .update(t.agentRuns)
    .set({ status: 'running' })
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.status, 'queued')))
    .returning({ id: t.agentRuns.id });
  return rows.length > 0;
}

/** Fail a run that never started (no-op unless it is still queued). */
export async function failQueuedRun(db: Db, runId: string, error: string): Promise<boolean> {
  const rows = await db
    .update(t.agentRuns)
    .set({
      status: 'failed',
      durationMs: 0,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: null,
      findingsCount: 0,
      grounding: '0/0 passed',
      error,
      finishedAt: new Date(),
    })
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.status, 'queued')))
    .returning({ id: t.agentRuns.id });
  return rows.length > 0;
}

export async function completeAgentRun(
  db: Db,
  runId: string,
  values: {
    status: 'done' | 'failed' | 'cancelled';
    durationMs: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number | null;
    findingsCount: number;
    grounding: string;
    /** Review score (0-100); null on failed/cancelled runs. */
    score?: number | null;
    /** Findings that tripped the agent's gate; 0 on failed/cancelled runs. */
    blockers?: number | null;
    /** Failure reason (status='failed') / cancellation note. Null clears it. */
    error?: string | null;
  },
): Promise<void> {
  await db
    .update(t.agentRuns)
    .set({
      status: values.status,
      durationMs: values.durationMs,
      tokensIn: values.tokensIn,
      tokensOut: values.tokensOut,
      costUsd: values.costUsd,
      findingsCount: values.findingsCount,
      grounding: values.grounding,
      score: values.score ?? null,
      blockers: values.blockers ?? null,
      error: values.error ?? null,
      finishedAt: new Date(),
    })
    .where(eq(t.agentRuns.id, runId));
}

/** Persist the WHOLE run log as ONE document. PK = runId → agent_runs. */
export async function saveRunTrace(db: Db, runId: string, trace: RunTrace): Promise<void> {
  await db
    .insert(t.runTraces)
    .values({ runId, trace })
    .onConflictDoUpdate({ target: t.runTraces.runId, set: { trace } });
}

export async function getRunTrace(db: Db, runId: string): Promise<RunTrace | undefined> {
  const [row] = await db.select().from(t.runTraces).where(eq(t.runTraces.runId, runId));
  return row ? (row.trace as RunTrace) : undefined;
}
