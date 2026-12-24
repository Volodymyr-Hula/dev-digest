/**
 * Multi-agent review reads on real Postgres (spec: specs/multi-agent-review.md, plan T-012).
 * Covers AC-018, AC-023, AC-038, AC-039, AC-047, EC-05, EC-06, NFR-02, NFR-07, NFR-08 of
 * `GET /multi-agent-runs/:id`, `GET /pulls/:id/multi-agent` and `GET /agents/run-estimates`.
 * Rows are inserted directly; no agent ever runs.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { AgentRunEstimate, LatestMultiAgentRun, MultiAgentRun } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const MODEL = 'gpt-4.1';
const CONFIG = 'src/config.ts';
/** Base of every `ran_at`; minutes are added per run. */
const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);
const at = (minutes: number) => new Date(T0 + minutes * 60_000);

type RunStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

/** Every method of an outside-world mock, spied: a read must reach none of them. */
function spyOnAll(mock: object) {
  const proto = Object.getPrototypeOf(mock) as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor' && typeof proto[name] === 'function')
    .map((name) => vi.spyOn(mock as any, name as never));
}

d('multi-agent reads (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let outsideSpies: ReturnType<typeof spyOnAll>;
  let seq = 0;

  const db = () => pg.handle.db;

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const [ws] = await db().select().from(t.workspaces);
    workspaceId = ws!.id;
    const [other] = await db().insert(t.workspaces).values({ name: 'Another workspace' }).returning();
    otherWorkspaceId = other!.id;
    const llm = new MockLLMProvider('openai', {});
    const github = new MockGitHubClient({ pulls: [] });
    outsideSpies = [...spyOnAll(llm), ...spyOnAll(github)];
    app = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        github,
        llm: { openai: llm, openrouter: llm, anthropic: llm },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  // ---- helpers -------------------------------------------------------------

  async function api(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) {
    const res = await app.inject({ method, url, ...(payload === undefined ? {} : { payload: payload as object }) });
    return { status: res.statusCode, body: res.body ? res.json() : undefined };
  }

  /** The body of a multi-agent run, checked against the shared contract. */
  async function readRun(id: string) {
    const res = await api('GET', `/multi-agent-runs/${id}`);
    expect(res.status).toBe(200);
    return MultiAgentRun.parse(res.body);
  }

  async function createAgent(name?: string): Promise<string> {
    const res = await api('POST', '/agents', {
      name: name ?? `Multi agent ${seq++}`,
      provider: 'openai',
      model: MODEL,
      system_prompt: 'You are a reviewer.',
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  async function createPr(ws = workspaceId) {
    const name = `multi-agent-${seq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 482,
        title: 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'a1b2c3d4',
        status: 'needs_review',
      })
      .returning();
    return pr!;
  }

  async function createMultiRun(prId: string, ranAt = at(0), ws = workspaceId): Promise<string> {
    const [row] = await db().insert(t.multiAgentRuns).values({ workspaceId: ws, prId, ranAt }).returning();
    return row!.id;
  }

  async function createRun(values: Partial<typeof t.agentRuns.$inferInsert>): Promise<string> {
    const [row] = await db()
      .insert(t.agentRuns)
      .values({ workspaceId, provider: 'openai', model: MODEL, status: 'done', kind: 'review', ...values })
      .returning();
    return row!.id;
  }

  async function createReview(
    prId: string,
    agentId: string,
    runId: string,
    findings: Partial<typeof t.findings.$inferInsert>[] = [],
    score = 80,
  ) {
    const [review] = await db()
      .insert(t.reviews)
      .values({
        workspaceId,
        prId,
        agentId,
        runId,
        kind: 'review',
        verdict: 'request_changes',
        summary: `Summary of run ${runId}`,
        score,
        model: MODEL,
      })
      .returning();
    if (findings.length === 0) return [];
    return db()
      .insert(t.findings)
      .values(
        findings.map((f) => ({
          reviewId: review!.id,
          file: CONFIG,
          startLine: 11,
          endLine: 11,
          severity: 'WARNING',
          category: 'bug',
          title: 'A title',
          rationale: 'A rationale.',
          confidence: 0.5,
          ...f,
        })),
      )
      .returning();
  }

  /** An agent with one run of a multi-agent run, in one call. */
  async function member(
    prId: string,
    multiAgentRunId: string,
    agentName: string,
    over: Partial<typeof t.agentRuns.$inferInsert> = {},
  ) {
    const agentId = await createAgent(agentName);
    const runId = await createRun({ agentId, agentName, prId, multiAgentRunId, ranAt: at(0), ...over });
    return { agentId, runId };
  }

  const finishedAfter = (ms: number) => new Date(at(0).getTime() + ms);

  // ---- GET /multi-agent-runs/:id ---------------------------------------------

  describe('GET /multi-agent-runs/:id', () => {
    it('returns the PR header and one column per agent run with status, duration, cost, score, findings and the group of overlapping lines (AC-038, AC-039)', async () => {
      const pr = await createPr();
      const id = await createMultiRun(pr.id);
      const a = await member(pr.id, id, 'Alpha', {
        durationMs: 4000,
        costUsd: 0.25,
        score: 40,
        finishedAt: finishedAfter(4000),
      });
      const b = await member(pr.id, id, 'Bravo', {
        durationMs: 9000,
        costUsd: 0.5,
        score: 70,
        finishedAt: finishedAfter(9000),
      });
      const c = await member(pr.id, id, 'Charlie', {
        status: 'failed',
        error: 'provider quota exceeded',
        durationMs: 2000,
        finishedAt: finishedAfter(2000),
      });
      const [fa] = await createReview(
        pr.id,
        a.agentId,
        a.runId,
        [
          {
            startLine: 11,
            endLine: 12,
            severity: 'CRITICAL',
            category: 'security',
            title: 'Hardcoded key',
            rationale: 'A live key is committed.',
            suggestion: 'Use an env var.',
            confidence: 0.9,
            acceptedAt: at(5),
          },
        ],
        40,
      );
      const [fb] = await createReview(
        pr.id,
        b.agentId,
        b.runId,
        [{ startLine: 12, endLine: 14, title: 'Key in source', rationale: 'Readable by anyone.' }],
        70,
      );
      const [memory] = await db()
        .insert(t.memory)
        .values({ workspaceId, repoId: pr.repoId, scope: 'repo', kind: 'learning', content: 'x', sourceFindingId: fa!.id })
        .returning();
      const [evalCase] = await db()
        .insert(t.evalCases)
        .values({
          workspaceId,
          ownerKind: 'agent',
          ownerId: a.agentId,
          name: 'case',
          status: 'active',
          inputDiff: 'diff',
          inputMeta: { title: null, body: null },
          expectedOutput: { type: 'must_find', file: CONFIG, start_line: 11, end_line: 12 },
          contentHash: `hash-${seq++}`,
          sourceFindingId: fa!.id,
        })
        .returning();

      const run = await readRun(id);

      expect(run).toMatchObject({
        id,
        pr_id: pr.id,
        pr_number: 482,
        pr_title: 'Add rate limiting',
        head_sha: 'a1b2c3d4',
        agent_count: 3,
        total_duration_ms: 9000,
        total_cost_usd: 0.75,
      });
      expect(new Date(run.ran_at).getTime()).toBe(at(0).getTime());
      expect(run.columns).toHaveLength(3);
      const column = (runId: string) => run.columns.find((col) => col.run_id === runId)!;
      expect(column(a.runId)).toMatchObject({
        agent_id: a.agentId,
        agent_name: 'Alpha',
        status: 'done',
        error: null,
        duration_ms: 4000,
        cost_usd: 0.25,
        score: 40,
        summary: `Summary of run ${a.runId}`,
      });
      expect(column(a.runId).findings).toEqual([
        expect.objectContaining({
          id: fa!.id,
          file: CONFIG,
          start_line: 11,
          end_line: 12,
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded key',
          rationale: 'A live key is committed.',
          suggestion: 'Use an env var.',
          confidence: 0.9,
          accepted_at: at(5).toISOString(),
          dismissed_at: null,
          memory_id: memory!.id,
          eval_case_id: evalCase!.id,
        }),
      ]);
      expect(column(b.runId)).toMatchObject({ status: 'done', duration_ms: 9000, cost_usd: 0.5, score: 70 });
      expect(column(b.runId).findings.map((f) => f.id)).toEqual([fb!.id]);
      expect(column(c.runId)).toMatchObject({
        agent_name: 'Charlie',
        status: 'failed',
        error: 'provider quota exceeded',
        duration_ms: 2000,
        cost_usd: null,
        score: null,
        findings: [],
      });

      // Lines 11-12 and 12-14 share line 12: one group, with a verdict per agent of the run.
      expect(run.conflicts).toHaveLength(1);
      const [group] = run.conflicts;
      expect(group).toMatchObject({
        file: CONFIG,
        start_line: 11,
        end_line: 14,
        title: 'Hardcoded key',
        is_conflict: true,
      });
      expect(Object.fromEntries(group!.takes.map((take) => [take.persona, [take.verdict, take.finding_ids]]))).toEqual({
        Alpha: ['CRITICAL', [fa!.id]],
        Bravo: ['WARNING', [fb!.id]],
        Charlie: ['no_result', []],
      });
    });

    it('reports queued, running and cancelled runs as such, without findings even when a review row already exists', async () => {
      const pr = await createPr();
      const id = await createMultiRun(pr.id);
      const q = await member(pr.id, id, 'Queued one', { status: 'queued' });
      const r = await member(pr.id, id, 'Running one', { status: 'running' });
      const x = await member(pr.id, id, 'Cancelled one', { status: 'cancelled', finishedAt: finishedAfter(100) });
      await createReview(pr.id, r.agentId, r.runId, [{}]);

      const run = await readRun(id);

      const byId = Object.fromEntries(run.columns.map((col) => [col.run_id, col]));
      expect(byId[q.runId]).toMatchObject({ status: 'queued', findings: [], duration_ms: null, score: null });
      expect(byId[r.runId]).toMatchObject({ status: 'running', findings: [], score: null, summary: null });
      expect(byId[x.runId]).toMatchObject({ status: 'cancelled', findings: [] });
      expect(run.total_cost_usd).toBeNull();
      expect(run.conflicts).toEqual([]);
    });

    it('each run of a PR stays readable at its own id after a newer run (AC-038)', async () => {
      const pr = await createPr();
      const first = await createMultiRun(pr.id, at(0));
      const a = await member(pr.id, first, 'First run agent');
      const second = await createMultiRun(pr.id, at(10));
      const b = await member(pr.id, second, 'Second run agent');

      expect((await readRun(first)).columns.map((col) => col.run_id)).toEqual([a.runId]);
      expect((await readRun(second)).columns.map((col) => col.run_id)).toEqual([b.runId]);
    });

    it('keeps the column, its name and its findings after the agent is deleted (EC-05)', async () => {
      const pr = await createPr();
      const id = await createMultiRun(pr.id);
      const a = await member(pr.id, id, 'Doomed reviewer');
      const [finding] = await createReview(pr.id, a.agentId, a.runId, [{}]);

      expect((await api('DELETE', `/agents/${a.agentId}`)).status).toBe(200);
      const run = await readRun(id);

      expect(run.columns).toHaveLength(1);
      expect(run.columns[0]).toMatchObject({ run_id: a.runId, agent_id: null, agent_name: 'Doomed reviewer', status: 'done' });
      expect(run.columns[0]!.findings.map((f) => f.id)).toEqual([finding!.id]);
      expect(run.conflicts[0]!.takes[0]).toMatchObject({ agent_id: null, persona: 'Doomed reviewer' });
    });

    it('drops the column and its findings when the agent run is deleted from the PR history (EC-06)', async () => {
      const pr = await createPr();
      const id = await createMultiRun(pr.id);
      const a = await member(pr.id, id, 'Kept', { costUsd: 0.25 });
      const b = await member(pr.id, id, 'Removed', { costUsd: 0.5 });
      const [keptFinding] = await createReview(pr.id, a.agentId, a.runId, [{}]);
      await createReview(pr.id, b.agentId, b.runId, [{ severity: 'CRITICAL' }, { startLine: 40, endLine: 41 }]);
      expect((await readRun(id)).conflicts).toHaveLength(2);

      expect((await api('DELETE', `/runs/${b.runId}`)).status).toBe(200);
      const run = await readRun(id);

      expect(run.agent_count).toBe(1);
      expect(run.total_cost_usd).toBe(0.25);
      expect(run.columns.map((col) => col.run_id)).toEqual([a.runId]);
      expect(run.conflicts).toHaveLength(1);
      expect(run.conflicts[0]!.takes).toEqual([
        expect.objectContaining({ run_id: a.runId, finding_ids: [keptFinding!.id] }),
      ]);
    });

    it('answers 404 for an unknown id and for a run of another workspace (AC-047, NFR-07)', async () => {
      const foreignPr = await createPr(otherWorkspaceId);
      const foreignRun = await createMultiRun(foreignPr.id, at(0), otherWorkspaceId);
      await createRun({ workspaceId: otherWorkspaceId, prId: foreignPr.id, multiAgentRunId: foreignRun });

      for (const id of [UNKNOWN_ID, foreignRun]) {
        const res = await api('GET', `/multi-agent-runs/${id}`);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('not_found');
      }
    });
  });

  // ---- GET /pulls/:id/multi-agent --------------------------------------------

  describe('GET /pulls/:id/multi-agent', () => {
    it('answers latest: null without a run, then the newest run of that PR by time (AC-023)', async () => {
      const pr = await createPr();
      const otherPr = await createPr();

      const none = await api('GET', `/pulls/${pr.id}/multi-agent`);
      expect(none.status).toBe(200);
      expect(none.body).toEqual({ latest: null });

      // The newer one is inserted first: the answer must follow `ran_at`, not insertion order.
      const newer = await createMultiRun(pr.id, at(30));
      await createMultiRun(pr.id, at(5));
      await createMultiRun(otherPr.id, at(60));

      const res = await api('GET', `/pulls/${pr.id}/multi-agent`);
      expect(res.status).toBe(200);
      const { latest } = LatestMultiAgentRun.parse(res.body);
      expect(latest!.id).toBe(newer);
      expect(new Date(latest!.ran_at).getTime()).toBe(at(30).getTime());
    });

    it('answers 404 for an unknown PR and for a PR of another workspace (NFR-07)', async () => {
      const foreignPr = await createPr(otherWorkspaceId);
      await createMultiRun(foreignPr.id, at(0), otherWorkspaceId);

      for (const id of [UNKNOWN_ID, foreignPr.id]) {
        const res = await api('GET', `/pulls/${id}/multi-agent`);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('not_found');
      }
    });
  });

  // ---- GET /agents/run-estimates ---------------------------------------------

  describe('GET /agents/run-estimates', () => {
    async function estimates() {
      const res = await api('GET', '/agents/run-estimates');
      // Not caught by `/agents/:id`, which would reject "run-estimates" as an id.
      expect(res.status).toBe(200);
      return AgentRunEstimate.array().parse(res.body);
    }
    const estimateOf = async (agentId: string) => (await estimates()).find((e) => e.agent_id === agentId);

    it('averages duration and cost of the latest 10 successful review runs on the current model only (AC-018)', async () => {
      const agentId = await createAgent();
      // Run i (1..10) is the newest ten: 1000·i ms, 0.25·i USD → means 5500 ms and 1.375 USD.
      // Runs -1 and 0 are older than all of them and would move both means a lot.
      // Inserted out of order, so only `ran_at` can pick the right ten.
      for (const i of [7, 2, -1, 9, 4, 10, 0, 1, 8, 3, 6, 5]) {
        await createRun({
          agentId,
          ranAt: at(100 + i),
          durationMs: i > 0 ? 1000 * i : 900_000,
          costUsd: i > 0 ? 0.25 * i : 500,
        });
      }
      // All newer than the sample, all to be left out.
      const excluded: Partial<typeof t.agentRuns.$inferInsert>[] = [
        { model: 'gpt-4o-mini' },
        { status: 'failed' },
        { status: 'cancelled' },
        { status: 'running' },
        { status: 'queued' },
        { kind: 'intent' },
        { kind: 'brief' },
      ];
      for (const [n, over] of excluded.entries()) {
        await createRun({ agentId, ranAt: at(200 + n), durationMs: 700_000, costUsd: 300, ...over });
      }

      const estimate = await estimateOf(agentId);

      expect(estimate).toEqual({ agent_id: agentId, avg_duration_ms: 5500, avg_cost_usd: 1.375, sample_size: 10 });
    });

    it('returns numbers (not numeric strings), an integer duration, and follows a model change (AC-018)', async () => {
      const agentId = await createAgent();
      await createRun({ agentId, ranAt: at(1), durationMs: 1000, costUsd: 0.125 });
      await createRun({ agentId, ranAt: at(2), durationMs: 1001, costUsd: 0.375 });
      await createRun({ agentId, ranAt: at(3), durationMs: 8000, costUsd: 2, model: 'gpt-4o-mini' });

      const res = await api('GET', '/agents/run-estimates');
      const raw = (res.body as { agent_id: string }[]).find((e) => e.agent_id === agentId) as Record<string, unknown>;
      expect(typeof raw.avg_duration_ms).toBe('number');
      expect(typeof raw.avg_cost_usd).toBe('number');
      expect(typeof raw.sample_size).toBe('number');
      expect(Number.isInteger(raw.avg_duration_ms)).toBe(true);
      expect(raw.avg_duration_ms).toBeGreaterThanOrEqual(1000);
      expect(raw.avg_duration_ms).toBeLessThanOrEqual(1001);
      expect(raw.avg_cost_usd).toBeCloseTo(0.25, 10);
      expect(raw.sample_size).toBe(2);

      expect((await api('PUT', `/agents/${agentId}`, { model: 'gpt-4o-mini' })).status).toBe(200);
      expect(await estimateOf(agentId)).toEqual({
        agent_id: agentId,
        avg_duration_ms: 8000,
        avg_cost_usd: 2,
        sample_size: 1,
      });
    });

    it('lists an agent without runs with nulls and sample_size 0, and an unpriced model without a cost', async () => {
      const fresh = await createAgent();
      const onlyFailed = await createAgent();
      await createRun({ agentId: onlyFailed, status: 'failed', durationMs: 10, costUsd: 1 });
      const unpriced = await createAgent();
      await createRun({ agentId: unpriced, ranAt: at(1), durationMs: 2000, costUsd: null });

      const all = await estimates();
      const of = (id: string) => all.find((e) => e.agent_id === id);

      for (const id of [fresh, onlyFailed]) {
        expect(of(id)).toEqual({ agent_id: id, avg_duration_ms: null, avg_cost_usd: null, sample_size: 0 });
      }
      expect(of(unpriced)).toEqual({ agent_id: unpriced, avg_duration_ms: 2000, avg_cost_usd: null, sample_size: 1 });
    });

    it('lists exactly the agents of the workspace (NFR-07)', async () => {
      const [foreign] = await db()
        .insert(t.agents)
        .values({ workspaceId: otherWorkspaceId, name: 'Foreign', provider: 'openai', model: MODEL, systemPrompt: 'p' })
        .returning();
      await createRun({ workspaceId: otherWorkspaceId, agentId: foreign!.id, durationMs: 5, costUsd: 1 });

      const ids = (await estimates()).map((e) => e.agent_id).sort();

      const own = await db().select({ id: t.agents.id }).from(t.agents).where(eq(t.agents.workspaceId, workspaceId));
      expect(ids).toEqual(own.map((a) => a.id).sort());
      expect(ids).not.toContain(foreign!.id);
    });
  });

  // ---- cross-cutting ----------------------------------------------------------

  it('reading a run, the latest run and the estimates calls neither the LLM nor GitHub (NFR-02)', async () => {
    const pr = await createPr();
    const id = await createMultiRun(pr.id);
    const a = await member(pr.id, id, 'Quiet one', { durationMs: 10 });
    const b = await member(pr.id, id, 'Quiet two', { durationMs: 20 });
    await createReview(pr.id, a.agentId, a.runId, [{ severity: 'CRITICAL' }]);
    await createReview(pr.id, b.agentId, b.runId, [{}]);
    outsideSpies.forEach((spy) => spy.mockClear());

    expect((await readRun(id)).conflicts).toHaveLength(1);
    expect((await api('GET', `/pulls/${pr.id}/multi-agent`)).status).toBe(200);
    expect((await api('GET', '/agents/run-estimates')).status).toBe(200);

    expect(outsideSpies.length).toBeGreaterThan(0);
    for (const spy of outsideSpies) expect(spy).not.toHaveBeenCalled();
  });

  it('a run without a multi-agent parent stays in the PR history with its review, and is no multi-agent run (NFR-08)', async () => {
    const pr = await createPr();
    const agentId = await createAgent('Legacy reviewer');
    // As stored before the schema change: no parent, no stored name, no finish time.
    const runId = await createRun({ agentId, prId: pr.id, durationMs: 1200 });
    const [finding] = await createReview(pr.id, agentId, runId, [{}]);

    const runs = await api('GET', `/pulls/${pr.id}/runs`);
    expect(runs.status).toBe(200);
    expect(runs.body).toEqual([
      expect.objectContaining({ run_id: runId, agent_id: agentId, agent_name: 'Legacy reviewer', status: 'done' }),
    ]);
    const reviews = await api('GET', `/pulls/${pr.id}/reviews`);
    expect(reviews.status).toBe(200);
    expect(reviews.body[0].findings.map((f: { id: string }) => f.id)).toEqual([finding!.id]);
    expect((await api('GET', `/pulls/${pr.id}/multi-agent`)).body).toEqual({ latest: null });
  });
});
