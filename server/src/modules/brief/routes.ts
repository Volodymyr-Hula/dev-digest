import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { PrBriefResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * PR Brief — summary, risk areas and review focus of a PR (spec: specs/pr-brief.md).
 *   GET  /pulls/:id/brief  → stored brief (or null) and whether the PR head moved since; never calls a model
 *   POST /pulls/:id/brief  → generate now (one model call), replacing the stored brief; no body
 * The service is the Container's single instance, so overlapping POSTs for one PR share one generation.
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.briefService;

  app.get('/pulls/:id/brief', { schema: { params: IdParams } }, async (req): Promise<PrBriefResponse> => {
    const { workspaceId } = await getContext(container, req);
    return service.get(workspaceId, req.params.id, req.log);
  });

  app.post(
    '/pulls/:id/brief',
    { schema: { params: IdParams }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req): Promise<PrBriefResponse> => {
      const { workspaceId } = await getContext(container, req);
      return service.generate(workspaceId, req.params.id, req.log);
    },
  );
}
