import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { EvalAgentDashboard, EvalDashboard, EvalRunRecord } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

/**
 * Agent evals dashboards on real Postgres (spec: specs/agent-evals.md AC-094,
 * AC-095, AC-127, AC-128, AC-131, AC-132, AC-133, C-06). History is inserted
 * straight into `eval_runs` so that dates, statuses and dataset versions are
 * exact; no model is called.
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[evals-dashboard] Docker not available - skipping integration tests.');
}

const MISSING = '00000000-0000-4000-8000-000000000000';
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

interface RunSeed {
  /** Age of the run. */
  ago: number;
  status?: 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
  kind?: 'set' | 'single';
  datasetVersion?: number;
  agentVersion?: number;
  recall?: number | null;
  precision?: number | null;
  citationAccuracy?: number | null;
}

d('agent evals - dashboards (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;
  const closers: (() => Promise<void>)[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  // The workspace dashboard is workspace-wide: every test starts without eval runs.
  beforeEach(async () => {
    await pg.handle.db.delete(t.evalRuns);
  });
  afterAll(async () => {
    for (const close of closers) await close();
    await pg?.stop();
  });

  const db = () => pg.handle.db;

  const app = (() => {
    let cached: ReturnType<typeof make> | undefined;
    function make() {
      return buildApp({
        config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
        db: db(),
        overrides: {
          git: new MockGitClient(),
          github: new MockGitHubClient(),
          llm: { openai: new MockLLMProvider('openai') },
        },
      });
    }
    return async () => {
      cached ??= make();
      const built = await cached;
      if (!closers.length) closers.push(() => built.close());
      return built;
    };
  })();

  async function newAgent(over: Partial<typeof t.agents.$inferInsert> = {}) {
    const [row] = await db()
      .insert(t.agents)
      .values({
        workspaceId,
        name: `Dash agent ${seq++}`,
        provider: 'openai',
        model: 'model-x',
        systemPrompt: 'review',
        ...over,
      })
      .returning();
    return row!;
  }

  async function addRuns(agentId: string, runs: RunSeed[]): Promise<string[]> {
    const rows = await db()
      .insert(t.evalRuns)
      .values(
        runs.map((r) => ({
          workspaceId,
          agentId,
          kind: r.kind ?? ('set' as const),
          status: r.status ?? ('completed' as const),
          ranAt: new Date(Date.now() - r.ago),
          agentVersion: r.agentVersion ?? 1,
          provider: 'openai',
          model: 'model-x',
          config: { provider: 'openai', model: 'model-x', strategy: 'auto', system_prompt: 'p', skills: [] },
          snapshot: [],
          skillsHash: 'h',
          datasetFingerprint: `fp-${r.datasetVersion ?? 1}`,
          datasetVersion: r.kind === 'single' ? null : (r.datasetVersion ?? 1),
          trials: 1,
          executionsTotal: 4,
          executionsDone: 4,
          casesTotal: 4,
          casesScored: 4,
          casesPassed: 3,
          recall: r.recall === undefined ? 0.5 : r.recall,
          precision: r.precision === undefined ? 0.5 : r.precision,
          citationAccuracy: r.citationAccuracy === undefined ? 1 : r.citationAccuracy,
        })),
      )
      .returning({ id: t.evalRuns.id });
    return rows.map((r) => r.id);
  }

  const agentDash = async (agentId: string, query = '') => {
    const res = await (await app()).inject({ method: 'GET', url: `/agents/${agentId}/eval-dashboard${query}` });
    expect(res.statusCode).toBe(200);
    return res.json() as EvalAgentDashboard;
  };
  const dashboard = async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/eval-dashboard' });
    expect(res.statusCode).toBe(200);
    return res.json() as EvalDashboard;
  };

  // ------------------------------------------------------------ period

  it('AC-094, AC-095: days limits the history and trend, never the latest run or its deltas; default is 30', async () => {
    const recent = await newAgent();
    const [r60, r20, r5, r2failed, r1] = await addRuns(recent.id, [
      { ago: 60 * DAY, recall: 0.2 },
      { ago: 20 * DAY, recall: 0.4 },
      { ago: 5 * DAY, recall: 0.6 },
      { ago: 2 * DAY, status: 'failed', recall: null, precision: null, citationAccuracy: null },
      { ago: 1 * DAY, recall: 0.8 },
    ]);
    // Only old runs: nothing falls into 7 days, yet the latest run must still be shown.
    const stale = await newAgent();
    const [s60, s20] = await addRuns(stale.id, [
      { ago: 60 * DAY, recall: 0.5, precision: 0.5 },
      { ago: 20 * DAY, recall: 0.7, precision: 0.5 },
    ]);

    // Expected: 7 days = runs of the last week, newest first; the failed one is in the history but not in the trend.
    const week = await agentDash(recent.id, '?days=7');
    expect(week.runs.map((r) => r.id)).toEqual([r1, r2failed, r5]);
    expect(week.trend.map((p) => p.run_id)).toEqual([r5, r1]);
    expect(week.latest!.id).toBe(r1);

    // Expected: no param = 30 days (the 20-day run is in, the 60-day run is out); 90 = all.
    expect((await agentDash(recent.id)).runs.map((r) => r.id)).toEqual([r1, r2failed, r5, r20]);
    expect((await agentDash(recent.id, '?days=30')).trend.map((p) => p.run_id)).toEqual([r20, r5, r1]);
    const all = await agentDash(recent.id, '?days=90');
    expect(all.runs.map((r) => r.id)).toEqual([r1, r2failed, r5, r20, r60]);
    expect(all.trend.map((p) => p.run_id)).toEqual([r60, r20, r5, r1]);

    // Expected: with nothing in the period, history and trend are empty but latest and deltas stay.
    const empty = await agentDash(stale.id, '?days=7');
    expect(empty.runs).toEqual([]);
    expect(empty.trend).toEqual([]);
    expect(empty.latest!.id).toBe(s20);
    expect(empty.deltas_pp!.recall).toBeCloseTo(20, 6);
    expect((await agentDash(stale.id, '?days=30')).runs.map((r) => r.id)).toEqual([s20]);
    expect((await agentDash(stale.id, '?days=90')).runs.map((r) => r.id)).toEqual([s20, s60]);

    // Expected: only 7, 30 and 90 are valid periods.
    const bad = await (await app()).inject({ method: 'GET', url: `/agents/${stale.id}/eval-dashboard?days=15` });
    expect(bad.statusCode).toBe(422);
  });

  // ------------------------------------------------------------ deltas and alerts

  it('AC-127, AC-128: deltas against the previous completed run of the same dataset; alert only for a drop of at least 1 point', async () => {
    // 0.91 -> 0.90 is exactly 1 point; precision rises; citation accuracy halves.
    const exact = await newAgent();
    await addRuns(exact.id, [
      { ago: 3 * DAY, recall: 0.91, precision: 0.8, citationAccuracy: 1, agentVersion: 1 },
      { ago: 1 * DAY, recall: 0.9, precision: 0.85, citationAccuracy: 0.5, agentVersion: 4 },
    ]);
    const dash = await agentDash(exact.id);
    expect(dash.deltas_pp!.recall).toBeCloseTo(-1, 6);
    expect(dash.deltas_pp!.precision).toBeCloseTo(5, 6);
    expect(dash.deltas_pp!.citation_accuracy).toBeCloseTo(-50, 6);
    // Expected: a banner for recall (exactly 1 pt) and citation accuracy, with the prompt version of the latest run; none for the rise.
    expect(dash.alerts.map((a) => a.metric).sort()).toEqual(['citation_accuracy', 'recall']);
    const recallAlert = dash.alerts.find((a) => a.metric === 'recall')!;
    expect(recallAlert.drop).toBeCloseTo(1, 6);
    expect(recallAlert.agent_version).toBe(4);
    expect(dash.alerts.find((a) => a.metric === 'citation_accuracy')!.drop).toBeCloseTo(50, 6);

    // Expected: 0.9 points is below the threshold.
    const small = await newAgent();
    await addRuns(small.id, [
      { ago: 3 * DAY, recall: 0.91 },
      { ago: 1 * DAY, recall: 0.901 },
    ]);
    const smallDash = await agentDash(small.id);
    expect(smallDash.deltas_pp!.recall).toBeCloseTo(-0.9, 6);
    expect(smallDash.alerts).toEqual([]);

    // Expected: the only earlier completed run has another dataset version -> no deltas, no alerts.
    const moved = await newAgent();
    await addRuns(moved.id, [
      { ago: 3 * DAY, datasetVersion: 1, recall: 0.9 },
      { ago: 1 * DAY, datasetVersion: 2, recall: 0.1 },
    ]);
    const movedDash = await agentDash(moved.id);
    expect(movedDash.latest!.dataset_version).toBe(2);
    expect(movedDash.deltas_pp).toBeNull();
    expect(movedDash.alerts).toEqual([]);

    // Expected: a metric without a value in either run has no delta (and no alert).
    const nullable = await newAgent();
    await addRuns(nullable.id, [
      { ago: 3 * DAY, recall: 0.5, precision: null },
      { ago: 1 * DAY, recall: 0.5, precision: 0.5 },
    ]);
    expect((await agentDash(nullable.id)).deltas_pp).toEqual({ recall: 0, precision: null, citation_accuracy: 0 });
  });

  it('a partial latest run is shown as latest without deltas; the alert still compares the completed runs', async () => {
    const agent = await newAgent();
    const [, , partial] = await addRuns(agent.id, [
      { ago: 5 * DAY, recall: 0.9 },
      { ago: 3 * DAY, recall: 0.8 },
      { ago: 1 * DAY, status: 'partial', recall: 0.1 },
    ]);
    const dash = await agentDash(agent.id);
    // Expected: latest = the newest completed or partial run; a partial run covers fewer cases, so no deltas.
    expect(dash.latest!.id).toBe(partial);
    expect(dash.latest!.status).toBe('partial');
    expect(dash.deltas_pp).toBeNull();
    // Expected: the banner compares the latest COMPLETED run (0.8) with the one before it (0.9).
    expect(dash.alerts).toHaveLength(1);
    expect(dash.alerts[0]).toMatchObject({ metric: 'recall' });
    expect(dash.alerts[0]!.drop).toBeCloseTo(10, 6);
    // Expected: the partial run has metrics, so it is in the trend.
    expect(dash.trend.map((p) => p.status)).toEqual(['completed', 'completed', 'partial']);
  });

  // ------------------------------------------------------------ no runs / running

  it('AC-132: an agent without runs has empty dashboards (agent page and workspace row); unknown agent is 404', async () => {
    const agent = await newAgent({ enabled: false });
    await db().insert(t.evalCases).values([
      {
        workspaceId,
        ownerKind: 'agent',
        ownerId: agent.id,
        name: 'active case',
        status: 'active',
        inputDiff: 'd',
        inputMeta: { title: null, body: null },
        expectedOutput: { type: 'must_not_flag', whole_diff: true },
        contentHash: 'h1',
      },
      {
        workspaceId,
        ownerKind: 'agent',
        ownerId: agent.id,
        name: 'draft case',
        status: 'draft',
        inputDiff: 'd',
        inputMeta: { title: null, body: null },
        expectedOutput: { type: 'must_not_flag', whole_diff: true },
        contentHash: 'h2',
      },
    ]);

    const dash = await agentDash(agent.id);
    expect(dash).toMatchObject({
      agent: { id: agent.id, name: agent.name, provider: 'openai', model: 'model-x', enabled: false },
      active_cases: 1,
      running: null,
      latest: null,
      deltas_pp: null,
      alerts: [],
      trend: [],
      runs: [],
    });

    const row = (await dashboard()).agents.find((a) => a.agent_id === agent.id)!;
    expect(row).toMatchObject({
      name: agent.name,
      model: 'model-x',
      enabled: false,
      active_cases: 1,
      running: false,
      latest: null,
      recall_series: [],
    });

    const missing = await (await app()).inject({ method: 'GET', url: `/agents/${MISSING}/eval-dashboard` });
    expect(missing.statusCode).toBe(404);
  });

  it('a run in progress is reported as running, never as latest', async () => {
    const agent = await newAgent();
    const [done, running] = await addRuns(agent.id, [
      { ago: 3 * DAY, recall: 0.5 },
      { ago: 1 * HOUR, status: 'running', recall: null, precision: null, citationAccuracy: null },
    ]);
    const dash = await agentDash(agent.id);
    expect(dash.running!.id).toBe(running);
    expect(dash.latest!.id).toBe(done);
    expect(dash.runs.map((r) => r.id)).toEqual([running, done]);
    expect(dash.trend.map((p) => p.run_id)).toEqual([done]);

    const row = (await dashboard()).agents.find((a) => a.agent_id === agent.id)!;
    expect(row.running).toBe(true);
    expect(row.latest!.id).toBe(done);
  });

  // ------------------------------------------------------------ workspace dashboard

  it('AC-131: the recall series holds only runs of the latest run\'s dataset version, oldest first; latest is the newest completed or partial run', async () => {
    const agent = await newAgent();
    const [, , , , p] = await addRuns(agent.id, [
      { ago: 10 * DAY, datasetVersion: 1, recall: 0.1 },
      { ago: 9 * DAY, datasetVersion: 1, recall: 0.2 },
      { ago: 8 * DAY, datasetVersion: 2, recall: 0.5 },
      { ago: 7 * DAY, datasetVersion: 2, recall: 0.6 },
      { ago: 6 * DAY, datasetVersion: 2, status: 'partial', recall: 0.7 },
      // Never in the series: no metrics, or not a set run.
      { ago: 5 * DAY, datasetVersion: 2, status: 'failed', recall: null, precision: null, citationAccuracy: null },
      { ago: 4 * DAY, datasetVersion: 2, status: 'cancelled', recall: null, precision: null, citationAccuracy: null },
      { ago: 1 * DAY, kind: 'single', recall: 0.99 },
    ]);
    const row = (await dashboard()).agents.find((r) => r.agent_id === agent.id)!;

    // Expected: version 1 is skipped; failed, cancelled and single runs are not points; the partial one is.
    expect(row.recall_series).toEqual([0.5, 0.6, 0.7]);
    expect(row.latest!.id).toBe(p);
    expect(row.latest!.dataset_version).toBe(2);

    // Expected: when the newest run went back to version 1, the series is version 1 only.
    const back = await newAgent();
    await addRuns(back.id, [
      { ago: 5 * DAY, datasetVersion: 1, recall: 0.1 },
      { ago: 4 * DAY, datasetVersion: 2, recall: 0.9 },
      { ago: 3 * DAY, datasetVersion: 1, recall: 0.3 },
    ]);
    const backRow = (await dashboard()).agents.find((r) => r.agent_id === back.id)!;
    expect(backRow.recall_series).toEqual([0.1, 0.3]);
  });

  it('AC-131: lists every agent of the workspace, enabled or not, with its model', async () => {
    const withRun = await newAgent({ model: 'model-a' });
    const disabled = await newAgent({ model: 'model-b', enabled: false });
    await addRuns(withRun.id, [{ ago: DAY }]);
    const rows = (await dashboard()).agents;
    const ids = rows.map((r) => r.agent_id);
    const all = await db().select({ id: t.agents.id }).from(t.agents);
    expect([...ids].sort()).toEqual(all.map((a) => a.id).sort());
    expect(rows.find((r) => r.agent_id === disabled.id)).toMatchObject({ model: 'model-b', enabled: false, latest: null });
    expect(rows.find((r) => r.agent_id === withRun.id)).toMatchObject({ model: 'model-a', active_cases: 0 });
    expect(rows.find((r) => r.agent_id === withRun.id)!.latest).not.toBeNull();
  });

  it('AC-133: 21 set runs across agents give the 20 newest, newest first; single runs are not listed', async () => {
    const one = await newAgent();
    const two = await newAgent();
    const ids: { id: string; agent: string }[] = [];
    // ago = 1..21 hours; runs alternate between the agents, statuses vary.
    for (let hours = 1; hours <= 21; hours++) {
      const agent = hours % 2 ? one : two;
      const [id] = await addRuns(agent.id, [{ ago: hours * HOUR, status: hours % 5 === 0 ? 'failed' : 'completed' }]);
      ids.push({ id: id!, agent: agent.name });
    }
    // Newer than all of them, but a single run.
    await addRuns(one.id, [{ ago: 30 * 60 * 1000, kind: 'single' }]);

    const recent = (await dashboard()).recent_runs;
    expect(recent).toHaveLength(20);
    expect(recent.map((r) => r.id)).toEqual(ids.slice(0, 20).map((r) => r.id));
    expect(recent.map((r) => r.id)).not.toContain(ids[20]!.id);
    expect(recent[0]).toMatchObject({ agent_name: ids[0]!.agent });
    // Expected: failed runs are listed with their status.
    expect(recent.filter((r: EvalRunRecord) => r.status === 'failed')).toHaveLength(4);
  });
});
