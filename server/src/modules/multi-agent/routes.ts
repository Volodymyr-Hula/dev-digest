import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AgentRunEstimate, LatestMultiAgentRun, MultiAgentRun } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * Multi-agent review — reads only (spec: specs/multi-agent-review.md). Runs are started by
 * the reviews module (POST /pulls/:id/review with agentIds).
 *   GET /multi-agent-runs/:id   → MultiAgentRun (columns + location groups)
 *   GET /pulls/:id/multi-agent  → LatestMultiAgentRun
 *   GET /agents/run-estimates   → AgentRunEstimate[]
 */
export default async function multiAgentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.multiAgentService;

  app.get('/multi-agent-runs/:id', { schema: { params: IdParams } }, async (req): Promise<MultiAgentRun> => {
    const { workspaceId } = await getContext(container, req);
    return service.get(workspaceId, req.params.id);
  });

  app.get('/pulls/:id/multi-agent', { schema: { params: IdParams } }, async (req): Promise<LatestMultiAgentRun> => {
    const { workspaceId } = await getContext(container, req);
    return service.latestForPull(workspaceId, req.params.id);
  });

  // A static path: the router matches it before `/agents/:id`.
  app.get('/agents/run-estimates', async (req): Promise<AgentRunEstimate[]> => {
    const { workspaceId } = await getContext(container, req);
    return service.estimates(workspaceId);
  });
}
