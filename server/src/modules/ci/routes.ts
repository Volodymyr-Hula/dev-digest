import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { CiExportInput, CiPreviewInput, CiRunsQuery } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * Export to CI (spec: specs/export-to-ci.md).
 *   POST /agents/:id/ci/preview       → the files an export would create; stores nothing
 *   POST /agents/:id/export-ci        → setup PR or zip
 *   GET  /agents/:id/ci-installations
 *   GET  /ci-runs?days=&agent_id=&repo=&status=&installation_id=
 *   POST /ci-runs/sync                → read new results from GitHub; takes no body (NFR-05)
 */
export default async function ciRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.ciService;
  const syncService = container.ciSyncService;

  app.post(
    '/agents/:id/ci/preview',
    { schema: { params: IdParams, body: CiPreviewInput } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.preview(workspaceId, req.params.id, req.body);
    },
  );

  app.post(
    '/agents/:id/export-ci',
    { schema: { params: IdParams, body: CiExportInput } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.export(workspaceId, req.params.id, req.body);
    },
  );

  app.get('/agents/:id/ci-installations', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.listInstallations(workspaceId, req.params.id);
  });

  app.get('/ci-runs', { schema: { querystring: CiRunsQuery } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.listRuns(workspaceId, req.query);
  });

  app.post('/ci-runs/sync', async (req) => {
    const { workspaceId } = await getContext(container, req);
    return syncService.sync(workspaceId, req.log);
  });
}
