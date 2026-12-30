import { z } from 'zod';
import { AgentRunEstimate, LatestMultiAgentRun, MultiAgentRun } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { MultiAgentRepository } from './repository.js';
import type { MultiAgentReads } from './types.js';
import {
  compareColumns,
  groupFindings,
  toColumn,
  toEstimate,
  totalCost,
  totalDuration,
} from './helpers.js';

export interface MultiAgentServiceDeps {
  repo: MultiAgentRepository;
  reads: MultiAgentReads;
  now?: () => number;
}

/**
 * Explicit safeParse: a shape violation is a 500, never a malformed 200. A plain Error
 * (not a ZodError, which app.ts maps to 422) falls through to the 500 handler.
 */
function checked<S extends z.ZodTypeAny>(schema: S, value: unknown, name: string): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`multi-agent response violates the ${name} contract: ${parsed.error.message}`);
  }
  return parsed.data;
}

/** Reads of multi-agent runs and run estimates. Never calls an LLM or GitHub. */
export class MultiAgentService {
  constructor(private readonly deps: MultiAgentServiceDeps) {}

  async get(workspaceId: string, id: string): Promise<MultiAgentRun> {
    const { repo, reads, now = Date.now } = this.deps;
    const parent = await repo.getRun(workspaceId, id);
    if (!parent) throw new NotFoundError('Multi-agent run not found');

    const runs = await repo.agentRuns(workspaceId, id);
    const reviews = await repo.reviewsByRunIds(
      workspaceId,
      runs.filter((r) => r.run.status === 'done').map((r) => r.run.id),
    );
    const findingIds = reviews.flatMap((r) => r.findings.map((f) => f.id));
    const [evalCaseIds, memoryIds] = await Promise.all([
      reads.evalCaseIdsByFinding(findingIds),
      reads.memoryIdsByFinding(findingIds),
    ]);

    const reviewByRun = new Map(reviews.map((r) => [r.runId, r]));
    const columns = runs
      .map((r) => toColumn(r, reviewByRun.get(r.run.id), evalCaseIds, memoryIds))
      .sort(compareColumns);

    return checked(
      MultiAgentRun,
      {
        id: parent.id,
        pr_id: parent.prId,
        pr_number: parent.prNumber,
        pr_title: parent.prTitle,
        head_sha: parent.headSha,
        ran_at: parent.ranAt.toISOString(),
        agent_count: columns.length,
        total_duration_ms: totalDuration(
          parent.ranAt,
          runs.map((r) => r.run),
          now(),
        ),
        total_cost_usd: totalCost(columns.map((c) => c.cost_usd)),
        columns,
        conflicts: groupFindings(columns),
      },
      'MultiAgentRun',
    );
  }

  async latestForPull(workspaceId: string, prId: string): Promise<LatestMultiAgentRun> {
    const pull = await this.deps.reads.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const row = await this.deps.repo.latestForPull(workspaceId, prId);
    return checked(
      LatestMultiAgentRun,
      { latest: row ? { id: row.id, ran_at: row.ranAt.toISOString() } : null },
      'LatestMultiAgentRun',
    );
  }

  async estimates(workspaceId: string): Promise<AgentRunEstimate[]> {
    const rows = await this.deps.repo.estimates(workspaceId);
    return checked(z.array(AgentRunEstimate), rows.map(toEstimate), 'AgentRunEstimate');
  }
}
