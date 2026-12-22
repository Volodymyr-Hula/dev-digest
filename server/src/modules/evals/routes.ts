import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { EvalCaseInput, EvalRunInput } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

const Days = z.enum(['7', '30', '90']).transform(Number);
const HistoryQuery = z.object({ days: Days.optional() });
const DashboardQuery = z.object({ days: Days.default('30') });
const CompareQuery = z.object({ base: z.string().uuid(), target: z.string().uuid() });

/**
 * Agent evals (spec: specs/agent-evals.md, as built: server/specs/agent-evals.md).
 *   POST   /findings/:id/eval-case            → case from an accepted / dismissed finding
 *   GET    /agents/:id/eval-cases             → cases without diffs · POST → new active case
 *   GET    /eval-cases/:id · PUT · DELETE
 *   POST   /eval-cases/:id/confirm            → draft becomes active
 *   POST   /eval-cases/:id/run                → one execution; answers after the model
 *   POST   /agents/:id/eval-runs              → start a set run; answers at once
 *   GET    /agents/:id/eval-runs?days=
 *   POST   /eval-runs/:id/cancel
 *   GET    /eval-runs/compare?base=&target=
 *   GET    /eval-runs/:id
 *   GET    /agents/:id/eval-dashboard?days=
 *   GET    /eval-dashboard
 */
export default async function evalsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.evalsService;

  // ---- cases ----
  app.post('/findings/:id/eval-case', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.createCaseFromFinding(workspaceId, req.params.id);
  });

  app.get('/agents/:id/eval-cases', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.listCases(workspaceId, req.params.id);
  });

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: EvalCaseInput } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.createCase(workspaceId, req.params.id, req.body);
    },
  );

  app.get('/eval-cases/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.getCase(workspaceId, req.params.id);
  });

  app.put(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: EvalCaseInput } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.updateCase(workspaceId, req.params.id, req.body);
    },
  );

  app.delete('/eval-cases/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.deleteCase(workspaceId, req.params.id);
  });

  app.post('/eval-cases/:id/confirm', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.confirmCase(workspaceId, req.params.id);
  });

  // Tight per-route limits: each call starts paid LLM executions.
  app.post(
    '/eval-cases/:id/run',
    { schema: { params: IdParams }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.runCase(workspaceId, req.params.id, req.log);
    },
  );

  // ---- set runs ----
  app.post(
    '/agents/:id/eval-runs',
    // Higher than the single-case limit: "Run evals" for all agents sends one request per agent.
    {
      schema: { params: IdParams, body: EvalRunInput },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.startRun(workspaceId, req.params.id, req.body, req.log);
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, querystring: HistoryQuery } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listRuns(workspaceId, req.params.id, req.query.days);
    },
  );

  app.post('/eval-runs/:id/cancel', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.cancelRun(workspaceId, req.params.id);
  });

  app.get('/eval-runs/compare', { schema: { querystring: CompareQuery } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.compare(workspaceId, req.query.base, req.query.target);
  });

  app.get('/eval-runs/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.getRun(workspaceId, req.params.id);
  });

  // ---- dashboards ----
  app.get(
    '/agents/:id/eval-dashboard',
    { schema: { params: IdParams, querystring: DashboardQuery } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.agentDashboard(workspaceId, req.params.id, req.query.days);
    },
  );

  app.get('/eval-dashboard', async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.dashboard(workspaceId);
  });
}
