import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type {
  AgentContext,
  ProjectDocContent,
  ProjectDocList,
  ProjectDocUsage,
  SkillContext,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

// The route schemas are deliberately loose: an over-long list, a duplicate or a
// bad path must answer 400 (AC-010, AC-040), but a zod schema failure is 422.
// The service enforces the real limits (`PROJECT_CONTEXT_LIMITS`, `validateDocPath`).
const ContentQuery = z.object({ path: z.string() });
const PathsBody = z.object({ paths: z.array(z.string()) });

/**
 * Project context (specs/project-context.md): repo Markdown docs attached to agents and skills.
 *   GET /repos/:id/project-docs                → ProjectDocList
 *   GET /repos/:id/project-docs/content?path=  → ProjectDocContent
 *   GET /project-docs/usage                    → ProjectDocUsage[]
 *   GET|PUT /agents/:id/context                → AgentContext
 *   GET|PUT /skills/:id/context                → SkillContext
 * The agent and skill routes live here, not in `agents/` / `skills/`: this
 * module owns the two link tables (a module never imports another's repository).
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.projectContextService;

  app.get('/repos/:id/project-docs', { schema: { params: IdParams } }, async (req): Promise<ProjectDocList> => {
    const { workspaceId } = await getContext(container, req);
    return service.list(workspaceId, req.params.id);
  });

  app.get(
    '/repos/:id/project-docs/content',
    { schema: { params: IdParams, querystring: ContentQuery } },
    async (req): Promise<ProjectDocContent> => {
      const { workspaceId } = await getContext(container, req);
      return service.content(workspaceId, req.params.id, req.query.path);
    },
  );

  app.get('/project-docs/usage', async (req): Promise<ProjectDocUsage[]> => {
    const { workspaceId } = await getContext(container, req);
    return service.usage(workspaceId);
  });

  app.get('/agents/:id/context', { schema: { params: IdParams } }, async (req): Promise<AgentContext> => {
    const { workspaceId } = await getContext(container, req);
    return service.getAgentContext(workspaceId, req.params.id);
  });

  app.put(
    '/agents/:id/context',
    { schema: { params: IdParams, body: PathsBody } },
    async (req): Promise<AgentContext> => {
      const { workspaceId } = await getContext(container, req);
      return service.setAgentContext(workspaceId, req.params.id, req.body.paths);
    },
  );

  app.get('/skills/:id/context', { schema: { params: IdParams } }, async (req): Promise<SkillContext> => {
    const { workspaceId } = await getContext(container, req);
    return service.getSkillContext(workspaceId, req.params.id);
  });

  app.put(
    '/skills/:id/context',
    { schema: { params: IdParams, body: PathsBody } },
    async (req): Promise<SkillContext> => {
      const { workspaceId } = await getContext(container, req);
      return service.setSkillContext(workspaceId, req.params.id, req.body.paths);
    },
  );
}
