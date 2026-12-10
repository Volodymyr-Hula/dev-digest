import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getContext } from '../_shared/context.js';

const RepoParams = z.object({ repoId: z.string().uuid() });

/**
 * Onboarding module — per-repo onboarding tour (spec: specs/onboarding-tour.md).
 *   GET  /repos/:repoId/onboarding           → tour + latest generation state + index state
 *   POST /repos/:repoId/onboarding/generate  → enqueue a generation job (202; 409 `generation_active` | `not_indexed`)
 */
export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.onboardingService;
  service.registerJobHandler();

  app.get('/repos/:repoId/onboarding', { schema: { params: RepoParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.get(workspaceId, req.params.repoId);
  });

  app.post(
    '/repos/:repoId/onboarding/generate',
    { schema: { params: RepoParams } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const result = await service.startGeneration(workspaceId, req.params.repoId);
      reply.code(202);
      return result;
    },
  );
}
