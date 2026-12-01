import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { BlastRadius, PriorPrsResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * Blast radius of a PR and the merged PRs that touched its files (spec: specs/blast-radius.md).
 *   GET /pulls/:id/blast       → BlastRadius (index reads only, never the LLM)
 *   GET /pulls/:id/prior-prs   → PriorPrsResponse (200 + `degraded` when GitHub is unavailable)
 */
export default async function blastRadiusRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.blastRadiusService;

  app.get('/pulls/:id/blast', { schema: { params: IdParams } }, async (req): Promise<BlastRadius> => {
    const { workspaceId } = await getContext(container, req);
    return service.getBlast(workspaceId, req.params.id, req.log);
  });

  app.get('/pulls/:id/prior-prs', { schema: { params: IdParams } }, async (req): Promise<PriorPrsResponse> => {
    const { workspaceId } = await getContext(container, req);
    return service.getPriorPrs(workspaceId, req.params.id, req.log);
  });
}
