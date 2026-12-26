import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import type { PrIntent, RepoRef, Review, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { DEFAULT_WORKSPACE_NAME, seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { IntentResolver } from '../src/modules/intent/types.js';
import * as t from '../src/db/schema.js';

/**
 * Run lifecycle of `POST /pulls/:id/review` with a set of agents, on real Postgres
 * (spec: specs/multi-agent-review.md AC-026..AC-037, AC-045, EC-01..EC-03, EC-10, EC-12).
 *
 * No fixed sleeps: tests hold the diff load and the LLM calls behind gates and poll
 * observable state with a deadline. `afterEach` opens every gate and drains the runs,
 * so nothing hangs and no run is left for the next app's boot reaper.
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

const finding = (id: string, title: string, file: string, line: number): Review['findings'][number] => ({
  id,
  severity: 'CRITICAL',
  category: 'security',
  title,
  file,
  start_line: line,
  end_line: line,
  rationale: 'Because.',
  confidence: 0.9,
  kind: 'finding',
});

/** One finding on a changed line, two the grounding gate must drop. */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded secret.',
  score: 42,
  findings: [
    finding('f-valid', 'Hardcoded Stripe secret key', 'src/config.ts', 11),
    finding('f-line', 'Phantom line', 'src/config.ts', 999),
    finding('f-file', 'Phantom file', 'src/nope.ts', 1),
  ],
};

const INTENT_TEXT = 'SHARED-INTENT-MARKER add rate limiting';
const INTERRUPTED = 'Interrupted: the API restarted before this run finished';
const TERMINAL = ['done', 'failed', 'cancelled'];

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { wait, open };
}

/** Poll `check` until it is truthy; throws after the deadline. */
async function until(what: string, check: () => unknown, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Fail instead of hanging when `promise` needs a gate that is still closed. */
async function withDeadline<T>(what: string, promise: PromiseLike<T>, timeoutMs = 10_000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out: ${what}`)), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const isSentinel = (tag: string) => tag.startsWith('barrier');

/**
 * LLM fake. An agent is recognised by the marker in its system prompt. With `hold`,
 * every call waits until it is released. Sentinel calls (see `barrier`) are never
 * held and never counted.
 */
class GatedLlm extends MockLLMProvider {
  private readonly started: { tag: string; prompt: string }[] = [];
  private waiting: { open: () => void }[] = [];
  private running = 0;
  peak = 0;
  readonly failures = new Map<string, string>();

  constructor(private hold: boolean) {
    super('openai', { structured: REVIEW_FIXTURE });
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const prompt = req.messages.map((m) => m.content).join('\n');
    const tag = /\[\[agent:([\w-]+)\]\]/.exec(prompt)?.[1] ?? 'unmarked';
    this.started.push({ tag, prompt });
    if (!isSentinel(tag)) this.peak = Math.max(this.peak, ++this.running);
    try {
      if (this.hold && !isSentinel(tag)) {
        const g = gate();
        this.waiting.push({ open: g.open });
        await g.wait;
      }
      const failure = this.failures.get(tag);
      if (failure) throw new Error(failure);
      return await super.completeStructured(req);
    } finally {
      if (!isSentinel(tag)) this.running--;
    }
  }

  get inFlight() {
    return this.running;
  }
  get batch() {
    return this.started.filter((c) => !isSentinel(c.tag));
  }
  get tags() {
    return this.batch.map((c) => c.tag).sort();
  }
  /** Let the oldest held call answer. */
  releaseOne(): void {
    const next = this.waiting.shift();
    if (!next) throw new Error('no held LLM call to release');
    next.open();
  }
  releaseAll(): void {
    this.hold = false;
    for (const w of this.waiting.splice(0)) w.open();
  }
}

/** Git fake that records which repo was diffed and can hold or fail the load. */
class GatedGit extends MockGitClient {
  readonly diffed: string[] = [];
  readonly gate = gate();
  fail = false;

  constructor(hold: boolean) {
    super({ diff: DIFF });
    if (!hold) this.gate.open();
  }

  override async diff(repo?: RepoRef) {
    this.diffed.push(repo?.name ?? '');
    await this.gate.wait;
    if (this.fail) throw new Error('git diff failed');
    return super.diff();
  }
}

d('multi-agent review run lifecycle (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;
  const open: { app: Awaited<ReturnType<typeof buildApp>>; llm: GatedLlm; git: GatedGit }[] = [];
  const extraGates: ReturnType<typeof gate>[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db
      .select()
      .from(t.workspaces)
      .where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  afterEach(async () => {
    for (const g of extraGates.splice(0)) g.open();
    for (const h of open) {
      h.git.gate.open();
      h.llm.releaseAll();
    }
    try {
      await until('every run of the test to finish', async () => {
        const active = await pg.handle.db
          .select({ id: t.agentRuns.id })
          .from(t.agentRuns)
          .where(inArray(t.agentRuns.status, ['queued', 'running']));
        return active.length === 0;
      });
    } finally {
      for (const h of open.splice(0)) await h.app.close();
      vi.restoreAllMocks();
    }
  });

  const db = () => pg.handle.db;

  async function boot(opts: { holdLlm?: boolean; holdDiff?: boolean; github?: MockGitHubClient } = {}) {
    const llm = new GatedLlm(opts.holdLlm ?? false);
    const git = new GatedGit(opts.holdDiff ?? false);
    const resolveIntent = vi.fn<IntentResolver['resolveForReview']>(
      async () => ({ dto: {} as PrIntent, promptText: INTENT_TEXT, origin: 'derived' }),
    );
    const app = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        embedder: new MockEmbedder(),
        git,
        ...(opts.github ? { github: opts.github } : {}),
        llm: { openai: llm, anthropic: llm, openrouter: llm },
        intent: { resolveForReview: resolveIntent },
      },
    });
    const harness = { app, llm, git, resolveIntent };
    open.push(harness);
    return harness;
  }
  type Harness = Awaited<ReturnType<typeof boot>>;

  async function setupPr(ws = workspaceId) {
    const name = `multi-api-${seq++}`;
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
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
        body: 'Add rate limiting.',
      })
      .returning();
    return { repo: repo!, pr: pr! };
  }

  async function makeAgent(h: Harness, prefix = 'agent', extra: Record<string, unknown> = {}) {
    const tag = `${prefix}-${seq++}`;
    const res = await h.app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: tag,
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: `[[agent:${tag}]] review`,
        ...extra,
      },
    });
    expect(res.statusCode).toBe(201);
    return { id: res.json().id as string, tag };
  }

  async function makeAgents(h: Harness, n: number) {
    const agents: { id: string; tag: string }[] = [];
    for (let i = 0; i < n; i++) agents.push(await makeAgent(h));
    return agents;
  }

  const post = (h: Harness, prId: string, payload: Record<string, unknown>) =>
    withDeadline(
      'POST /pulls/:id/review did not answer while the runs are still blocked',
      h.app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload }),
    );

  type Started = {
    multi_agent_run_id: string | null;
    runs: { run_id: string; agent_id: string; agent_name: string }[];
  };

  async function start(h: Harness, prId: string, payload: Record<string, unknown>): Promise<Started> {
    const res = await post(h, prId, payload);
    expect(res.statusCode).toBe(200);
    return res.json() as Started;
  }

  const rowsOf = (prId: string) => db().select().from(t.agentRuns).where(eq(t.agentRuns.prId, prId));

  /** Rows in the order of `runIds`. */
  async function rowsInOrder(prId: string, runIds: string[]) {
    const byId = new Map((await rowsOf(prId)).map((r) => [r.id, r]));
    return runIds.map((id) => byId.get(id)!);
  }

  async function statuses(prId: string, runIds: string[]) {
    return (await rowsInOrder(prId, runIds)).map((r) => r.status);
  }

  async function count(prId: string, runIds: string[], status: string) {
    return (await statuses(prId, runIds)).filter((s) => s === status).length;
  }

  async function finished(prId: string, runIds: string[]) {
    await until(`${runIds.length} run(s) to finish`, async () =>
      (await statuses(prId, runIds)).every((s) => TERMINAL.includes(s ?? '')),
    );
  }

  /**
   * Run one more review through the whole pipeline. When it is done, any run that
   * was free to start before it has also reached the LLM.
   */
  async function barrier(h: Harness) {
    const { pr } = await setupPr();
    const sentinel = await makeAgent(h, 'barrier');
    const body = await start(h, pr.id, { agentId: sentinel.id });
    await finished(pr.id, [body.runs[0]!.run_id]);
  }

  async function tableSizes() {
    const runs = await db().select({ id: t.agentRuns.id }).from(t.agentRuns);
    const parents = await db().select({ id: t.multiAgentRuns.id }).from(t.multiAgentRuns);
    return { runs: runs.length, parents: parents.length };
  }

  const get = async (h: Harness, url: string) => (await h.app.inject({ method: 'GET', url })).json();

  const cancel = async (h: Harness, runId: string) => {
    const res = await h.app.inject({ method: 'POST', url: `/runs/${runId}/cancel` });
    expect(res.statusCode).toBe(200);
  };

  it('AC-026/027/031/032/033: 6 agents answer before any finishes, run 4 at a time over one diff and intent', async () => {
    const h = await boot({ holdLlm: true, holdDiff: true });
    const { repo, pr } = await setupPr();
    const agents = await makeAgents(h, 6);

    const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
    const runIds = body.runs.map((r) => r.run_id);
    expect(body.multi_agent_run_id).toEqual(expect.any(String));
    expect(new Set(runIds).size).toBe(6);
    expect(body.runs.map((r) => [r.agent_id, r.agent_name]).sort()).toEqual(
      agents.map((a) => [a.id, a.tag]).sort(),
    );

    const parents = await db().select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, pr.id));
    expect(parents).toEqual([
      expect.objectContaining({ id: body.multi_agent_run_id, prId: pr.id, workspaceId }),
    ]);
    const rows = await rowsOf(pr.id);
    expect(rows.map((r) => r.id).sort()).toEqual([...runIds].sort());
    expect(rows.every((r) => r.multiAgentRunId === body.multi_agent_run_id)).toBe(true);
    expect(rows.map((r) => r.status)).toEqual(Array(6).fill('queued'));
    expect(h.llm.batch).toHaveLength(0);

    h.git.gate.open();
    await until('4 LLM calls in flight', () => h.llm.inFlight === 4);
    await barrier(h);
    expect(h.llm.batch).toHaveLength(4);
    expect(await count(pr.id, runIds, 'running')).toBe(4);
    expect(await count(pr.id, runIds, 'queued')).toBe(2);

    h.llm.releaseOne();
    await until('the fifth agent to start', () => h.llm.batch.length === 5);
    await until('one run done', async () => (await count(pr.id, runIds, 'done')) === 1);
    expect(h.llm.inFlight).toBe(4);
    expect(await count(pr.id, runIds, 'running')).toBe(4);
    expect(await count(pr.id, runIds, 'queued')).toBe(1);

    h.llm.releaseOne();
    await until('the sixth agent to start', () => h.llm.batch.length === 6);

    h.llm.releaseAll();
    await finished(pr.id, runIds);
    expect(await statuses(pr.id, runIds)).toEqual(Array(6).fill('done'));
    expect(h.llm.peak).toBe(4);
    expect(h.llm.tags).toEqual(agents.map((a) => a.tag).sort());
    // One diff load and one intent resolution for the request, shared by every agent.
    expect(h.git.diffed.filter((name) => name === repo.name)).toHaveLength(1);
    expect(h.resolveIntent.mock.calls.filter(([, pull]) => pull.id === pr.id)).toHaveLength(1);
    expect(h.llm.batch.every((c) => c.prompt.includes(INTENT_TEXT))).toBe(true);
  });

  it('AC-034: one failing agent does not stop the others, which store their findings', async () => {
    const h = await boot();
    const { pr } = await setupPr();
    const agents = await makeAgents(h, 6);
    h.llm.failures.set(agents[0]!.tag, 'model exploded');

    const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
    const runIds = body.runs.map((r) => r.run_id);
    await finished(pr.id, runIds);

    const rows = await rowsInOrder(pr.id, runIds);
    const failedIndex = body.runs.findIndex((r) => r.agent_id === agents[0]!.id);
    expect(rows[failedIndex]).toMatchObject({ status: 'failed' });
    expect(rows[failedIndex]!.error).toContain('model exploded');
    const others = rows.filter((_, i) => i !== failedIndex);
    expect(others.map((r) => [r.status, r.findingsCount])).toEqual(Array(5).fill(['done', 1]));

    const reviews = await get(h, `/pulls/${pr.id}/reviews`);
    expect(reviews.map((r: { run_id: string }) => r.run_id).sort()).toEqual(
      others.map((r) => r.id).sort(),
    );
    expect(reviews.every((r: { findings: unknown[] }) => r.findings.length === 1)).toBe(true);
  });

  it('AC-034: a run that cannot be started is failed alone; the rest of the batch completes', async () => {
    const h = await boot();
    const { pr } = await setupPr();
    const agents = await makeAgents(h, 3);
    vi.spyOn(ReviewRepository.prototype, 'claimQueuedRun').mockRejectedValueOnce(new Error('claim blew up'));

    const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
    const runIds = body.runs.map((r) => r.run_id);
    await finished(pr.id, runIds);

    const rows = await rowsInOrder(pr.id, runIds);
    expect(rows.map((r) => r.status).sort()).toEqual(['done', 'done', 'failed']);
    expect(rows.find((r) => r.status === 'failed')!.error).toContain('claim blew up');
    expect(h.llm.batch).toHaveLength(2);
  });

  it('AC-036/046: a queued run cancelled while 4 others run is never sent; done, failed and cancelled record a finish', async () => {
    const h = await boot({ holdLlm: true });
    const { pr } = await setupPr();
    const agents = await makeAgents(h, 6);

    const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
    const runIds = body.runs.map((r) => r.run_id);
    h.llm.failures.set(agents.find((a) => a.id === body.runs[0]!.agent_id)!.tag, 'model exploded');
    await until('4 LLM calls in flight', () => h.llm.inFlight === 4);
    // The queue follows request order, so the sixth run is taken after the fifth.
    expect((await statuses(pr.id, runIds)).slice(4)).toEqual(['queued', 'queued']);
    const cancelled = body.runs[4]!;

    await cancel(h, cancelled.run_id);
    expect((await statuses(pr.id, runIds))[4]).toBe('cancelled');

    h.llm.releaseAll();
    await finished(pr.id, runIds);
    expect(await statuses(pr.id, runIds)).toEqual(['failed', 'done', 'done', 'done', 'cancelled', 'done']);
    const rows = await rowsInOrder(pr.id, runIds);
    expect(rows.map((r) => r.finishedAt)).toEqual(Array(6).fill(expect.any(Date)));
    const view = await get(h, `/multi-agent-runs/${body.multi_agent_run_id}`);
    expect(view.total_duration_ms).toEqual(expect.any(Number));
    expect(h.llm.tags).toEqual(
      agents
        .filter((a) => a.id !== cancelled.agent_id)
        .map((a) => a.tag)
        .sort(),
    );
    const reviews = await get(h, `/pulls/${pr.id}/reviews`);
    expect(reviews.map((r: { run_id: string }) => r.run_id)).not.toContain(cancelled.run_id);
  });

  it('AC-036: a run cancelled while the diff is still loading sends no LLM request', async () => {
    const h = await boot({ holdDiff: true });
    const { pr } = await setupPr();
    const agents = await makeAgents(h, 2);

    const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
    const runIds = body.runs.map((r) => r.run_id);
    await until('the diff load to start', () => h.git.diffed.length === 1);
    await cancel(h, runIds[0]!);

    h.git.gate.open();
    await finished(pr.id, runIds);
    expect(await statuses(pr.id, runIds)).toEqual(['cancelled', 'done']);
    const kept = agents.find((a) => a.id === body.runs[1]!.agent_id)!;
    expect(h.llm.tags).toEqual([kept.tag]);
  });

  it('AC-035: a failed diff load fails every run with the load error; a cancelled run stays cancelled', async () => {
    const h = await boot({ holdDiff: true });
    const { pr } = await setupPr();
    const agents = await makeAgents(h, 6);
    // Both diff sources fail: git, then the stored patches it falls back to.
    h.git.fail = true;
    vi.spyOn(ReviewRepository.prototype, 'getPrFiles').mockRejectedValue(new Error('patch store offline'));

    const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
    const runIds = body.runs.map((r) => r.run_id);
    await until('the diff load to start', () => h.git.diffed.length === 1);
    await cancel(h, runIds[1]!);

    h.git.gate.open();
    await finished(pr.id, runIds);

    const history: { run_id: string; status: string; error: string | null }[] = await get(
      h,
      `/pulls/${pr.id}/runs`,
    );
    const byId = new Map(history.map((r) => [r.run_id, r]));
    expect(byId.get(runIds[1]!)!.status).toBe('cancelled');
    expect(byId.get(runIds[1]!)!.error).not.toContain('patch store offline');
    for (const runId of runIds.filter((_, i) => i !== 1)) {
      expect(byId.get(runId)).toMatchObject({
        status: 'failed',
        error: expect.stringContaining('patch store offline'),
      });
    }
    expect(h.llm.batch).toHaveLength(0);
    expect((await rowsOf(pr.id)).map((r) => r.finishedAt)).toEqual(Array(6).fill(expect.any(Date)));
    // The reason survives in the saved trace of a run that never started.
    await until('the trace of a failed run', async () => {
      const res = await h.app.inject({ method: 'GET', url: `/runs/${runIds[0]}/trace` });
      return (
        res.statusCode === 200 &&
        res.json().log.some((l: { msg: string }) => l.msg.includes('patch store offline'))
      );
    });
  });

  describe('git diff fails, so the PR files come from GitHub', () => {
    const PATCH = '@@ -10,3 +10,4 @@\n   port: 3000,\n+  importedFromGitHub: true,\n   redisUrl: x,';
    const file = (path: string, patch?: string) => ({ path, additions: 1, deletions: 0, patch });
    const filesOf = (prId: string) => db().select().from(t.prFiles).where(eq(t.prFiles.prId, prId));

    /** Every run of the PR failed with `error`, nothing was reviewed and no LLM was asked. */
    async function expectFailedUnreviewed(h: Harness, prId: string, error: RegExp) {
      for (const row of await rowsOf(prId)) {
        expect(row).toMatchObject({ status: 'failed', error: expect.stringMatching(error) });
      }
      expect(h.llm.batch).toHaveLength(0);
      // Intent derivation is an LLM call too.
      expect(h.resolveIntent).not.toHaveBeenCalled();
      expect(await get(h, `/pulls/${prId}/reviews`)).toEqual([]);
      const [pr] = await db().select().from(t.pullRequests).where(eq(t.pullRequests.id, prId));
      expect(pr!.lastReviewedSha).toBeNull();
    }

    it('imports the files from GitHub; two parallel requests review them and store each file once', async () => {
      const github = new MockGitHubClient({
        detail: { files: [file('src/config.ts', PATCH), file('src/other.ts', PATCH)] },
      });
      const imports = vi.spyOn(github, 'getPullRequest');
      const h = await boot({ holdDiff: true, github });
      h.git.fail = true;
      const { pr } = await setupPr();
      const agents = await makeAgents(h, 3);
      const agentIds = agents.map((a) => a.id);

      const first = await start(h, pr.id, { agentIds });
      const second = await start(h, pr.id, { agentIds });
      await until('both diff loads to start', () => h.git.diffed.length === 2);
      h.git.gate.open();
      const runIds = [...first.runs, ...second.runs].map((r) => r.run_id);
      await finished(pr.id, runIds);

      expect(await statuses(pr.id, runIds)).toEqual(Array(6).fill('done'));
      // Every agent saw the imported patch, not an empty diff.
      expect(h.llm.batch).toHaveLength(6);
      for (const call of h.llm.batch) expect(call.prompt).toContain('importedFromGitHub: true');
      // One import per request at most, never one per agent.
      expect(imports.mock.calls.length).toBeLessThanOrEqual(2);
      expect((await filesOf(pr.id)).map((f) => f.path).sort()).toEqual(['src/config.ts', 'src/other.ts']);
    });

    const OLD_PATCH = PATCH.replace('importedFromGitHub', 'storedForOldHead');
    const pullRow = async (prId: string) =>
      (await db().select().from(t.pullRequests).where(eq(t.pullRequests.id, prId)))[0]!;

    /** One agent reviews a PR that has files of an older head stored. */
    async function reviewWithStoredFiles(github: MockGitHubClient) {
      const h = await boot({ github });
      h.git.fail = true;
      const { pr } = await setupPr();
      await db().insert(t.prFiles).values({ prId: pr.id, path: 'src/config.ts', patch: OLD_PATCH });
      const agent = await makeAgent(h);
      const body = await start(h, pr.id, { agentIds: [agent.id] });
      const runId = body.runs[0]!.run_id;
      await finished(pr.id, [runId]);
      expect(await statuses(pr.id, [runId])).toEqual(['done']);
      const trace = await get(h, `/runs/${runId}/trace`);
      return { h, pr, log: trace.log.map((l: { msg: string }) => l.msg) as string[] };
    }

    it('replaces stored files of an older head and marks the head GitHub returned as reviewed', async () => {
      // The PR row still holds a1b2c3d4: GitHub is ahead of the last list sync.
      const { h, pr, log } = await reviewWithStoredFiles(
        new MockGitHubClient({
          detail: { head_sha: 'newhead1', files: [file('src/config.ts', PATCH)] },
        }),
      );

      expect(h.llm.batch[0]!.prompt).toContain('importedFromGitHub: true');
      expect(h.llm.batch[0]!.prompt).not.toContain('storedForOldHead');
      expect((await filesOf(pr.id)).map((f) => f.patch)).toEqual([PATCH]);
      expect(await pullRow(pr.id)).toMatchObject({ headSha: 'newhead1', lastReviewedSha: 'newhead1' });
      expect(log.filter((m) => m.startsWith('Warning'))).toEqual([]);
    });

    it('reviews the stored files when GitHub is unreachable: warns and does not mark the head as reviewed', async () => {
      const github = new MockGitHubClient();
      vi.spyOn(github, 'getPullRequest').mockRejectedValue(new Error('GitHub is down'));
      const { h, pr, log } = await reviewWithStoredFiles(github);

      expect(h.llm.batch[0]!.prompt).toContain('storedForOldHead: true');
      expect(log).toContainEqual(expect.stringMatching(/^Warning: .*GitHub is down.*may be older than the PR head/));
      expect(await pullRow(pr.id)).toMatchObject({ headSha: 'a1b2c3d4', lastReviewedSha: null });
    });

    it('marks the PR head as reviewed when git diff works, without asking GitHub', async () => {
      const github = new MockGitHubClient({ detail: { head_sha: 'newhead1' } });
      const imports = vi.spyOn(github, 'getPullRequest');
      const h = await boot({ github });
      const { pr } = await setupPr();
      const agent = await makeAgent(h);
      const body = await start(h, pr.id, { agentIds: [agent.id] });
      await finished(pr.id, [body.runs[0]!.run_id]);

      expect(imports).not.toHaveBeenCalled();
      expect((await pullRow(pr.id)).lastReviewedSha).toBe('a1b2c3d4');
    });

    it("gives the imported description and head to the agents' prompt and to intent in the first run", async () => {
      const h = await boot({
        github: new MockGitHubClient({
          detail: { body: 'FRESH-DESCRIPTION', head_sha: 'newhead1', files: [file('src/config.ts', PATCH)] },
        }),
      });
      h.git.fail = true;
      const { pr } = await setupPr();
      // Known from the PR list only: the list has no description.
      await db().update(t.pullRequests).set({ body: null }).where(eq(t.pullRequests.id, pr.id));
      const agents = await makeAgents(h, 2);

      const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
      await finished(pr.id, body.runs.map((r) => r.run_id));

      expect(h.llm.batch).toHaveLength(2);
      for (const call of h.llm.batch) expect(call.prompt).toContain('FRESH-DESCRIPTION');
      expect(h.resolveIntent.mock.calls[0]![1]).toMatchObject({ body: 'FRESH-DESCRIPTION', headSha: 'newhead1' });
    });

    it.each([
      ['has no files', []],
      ['has only files without a patch', [file('logo.png')]],
    ])('fails every run without an LLM call when the PR on GitHub %s', async (_case, files) => {
      const h = await boot({ github: new MockGitHubClient({ detail: { files } }) });
      h.git.fail = true;
      const { pr } = await setupPr();
      const agents = await makeAgents(h, 2);

      const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
      await finished(pr.id, body.runs.map((r) => r.run_id));

      await expectFailedUnreviewed(h, pr.id, /no diff to review: the PR files hold no changed lines/);
    });

    it('fails every run with the reason when GitHub cannot be reached', async () => {
      const github = new MockGitHubClient();
      vi.spyOn(github, 'getPullRequest').mockRejectedValue(new Error('GitHub is down'));
      const h = await boot({ github });
      h.git.fail = true;
      const { pr } = await setupPr();
      const agents = await makeAgents(h, 2);

      const body = await start(h, pr.id, { agentIds: agents.map((a) => a.id) });
      await finished(pr.id, body.runs.map((r) => r.run_id));

      await expectFailedUnreviewed(h, pr.id, /could not import the PR files from GitHub \(GitHub is down\)/);
    });
  });

  it('AC-028/NFR-07: an unknown or foreign agent id or PR answers 404 and creates nothing', async () => {
    const h = await boot();
    const { pr } = await setupPr();
    const known = await makeAgent(h);
    const [other] = await db().insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const [foreign] = await db()
      .insert(t.agents)
      .values({ workspaceId: other!.id, name: 'foreign', provider: 'openai', model: 'gpt-4.1', systemPrompt: 'x' })
      .returning();
    const foreignPr = (await setupPr(other!.id)).pr;
    const before = await tableSizes();

    for (const bad of [randomUUID(), foreign!.id]) {
      const res = await post(h, pr.id, { agentIds: [known.id, bad] });
      expect(res.statusCode).toBe(404);
    }
    for (const badPr of [randomUUID(), foreignPr.id]) {
      const res = await post(h, badPr, { agentIds: [known.id] });
      expect(res.statusCode).toBe(404);
    }

    expect(await tableSizes()).toEqual(before);
    expect(h.llm.batch).toHaveLength(0);
  });

  it('AC-029: 0 or 21 agent ids are rejected without any run; 20 are accepted', async () => {
    const h = await boot();
    const { pr } = await setupPr();
    const ids = (await makeAgents(h, 21)).map((a) => a.id);
    const before = await tableSizes();

    for (const agentIds of [[], ids]) {
      const res = await post(h, pr.id, { agentIds });
      expect(res.statusCode).toBe(422);
    }
    expect(await tableSizes()).toEqual(before);
    expect(h.llm.batch).toHaveLength(0);

    const body = await start(h, pr.id, { agentIds: ids.slice(0, 20) });
    expect(body.runs).toHaveLength(20);
    await finished(
      pr.id,
      body.runs.map((r) => r.run_id),
    );
  });

  it('EC-01/EC-02: one agent, also when sent several times, gives one multi-agent run with one agent run', async () => {
    const h = await boot();
    const agent = await makeAgent(h);

    for (const agentIds of [[agent.id], [agent.id, agent.id, agent.id.toUpperCase()]]) {
      const { pr } = await setupPr();
      const body = await start(h, pr.id, { agentIds });
      expect(body.multi_agent_run_id).toEqual(expect.any(String));
      expect(body.runs.map((r) => r.agent_id)).toEqual([agent.id]);
      await finished(
        pr.id,
        body.runs.map((r) => r.run_id),
      );
      const rows = await rowsOf(pr.id);
      expect(rows.map((r) => [r.multiAgentRunId, r.status])).toEqual([[body.multi_agent_run_id, 'done']]);
    }
    expect(h.llm.batch).toHaveLength(2);
  });

  it('EC-12: a second multi-agent run on the same PR proceeds independently with its own limit of 4', async () => {
    const h = await boot({ holdLlm: true });
    const { pr } = await setupPr();
    const agentIds = (await makeAgents(h, 5)).map((a) => a.id);

    const first = await start(h, pr.id, { agentIds });
    const firstIds = first.runs.map((r) => r.run_id);
    await until('4 calls of the first run', () => h.llm.inFlight === 4);

    const second = await start(h, pr.id, { agentIds });
    const secondIds = second.runs.map((r) => r.run_id);
    expect(second.multi_agent_run_id).not.toBe(first.multi_agent_run_id);
    await until('4 more calls, of the second run', () => h.llm.inFlight === 8);
    await barrier(h);
    expect(h.llm.batch).toHaveLength(8);
    for (const ids of [firstIds, secondIds]) {
      expect(await count(pr.id, ids, 'running')).toBe(4);
      expect(await count(pr.id, ids, 'queued')).toBe(1);
    }

    // The oldest held call belongs to the first run: only that run's queue moves.
    h.llm.releaseOne();
    await until('the fifth agent of the first run to start', () => h.llm.batch.length === 9);
    await until('one run of the first batch done', async () => (await count(pr.id, firstIds, 'done')) === 1);
    expect(await count(pr.id, firstIds, 'queued')).toBe(0);
    expect(await count(pr.id, secondIds, 'queued')).toBe(1);
    expect(await count(pr.id, secondIds, 'running')).toBe(4);

    h.llm.releaseAll();
    await finished(pr.id, [...firstIds, ...secondIds]);
    expect(await statuses(pr.id, [...firstIds, ...secondIds])).toEqual(Array(10).fill('done'));
    const rows = await rowsOf(pr.id);
    for (const [body, ids] of [
      [first, firstIds],
      [second, secondIds],
    ] as const) {
      expect(
        rows
          .filter((r) => r.multiAgentRunId === body.multi_agent_run_id)
          .map((r) => r.id)
          .sort(),
      ).toEqual([...ids].sort());
    }
  });

  it('EC-05: deleting an agent after its run keeps its column, named from the stored run', async () => {
    const h = await boot();
    const { pr } = await setupPr();
    const [kept, gone] = await makeAgents(h, 2);

    const body = await start(h, pr.id, { agentIds: [kept!.id, gone!.id] });
    const runIds = body.runs.map((r) => r.run_id);
    await finished(pr.id, runIds);
    expect((await rowsInOrder(pr.id, runIds)).map((r) => r.agentName)).toEqual([kept!.tag, gone!.tag]);

    const deleted = await h.app.inject({ method: 'DELETE', url: `/agents/${gone!.id}` });
    expect(deleted.statusCode).toBe(200);

    const view = await get(h, `/multi-agent-runs/${body.multi_agent_run_id}`);
    const columns: { run_id: string; agent_id: string | null; agent_name: string }[] = view.columns;
    const byRun = new Map(columns.map((c) => [c.run_id, [c.agent_id, c.agent_name]]));
    expect(columns).toHaveLength(2);
    expect(byRun.get(runIds[0]!)).toEqual([kept!.id, kept!.tag]);
    expect(byRun.get(runIds[1]!)).toEqual([null, gone!.tag]);
  });

  it('AC-030: agentId and all:true run as before and create no multi-agent run', async () => {
    const h = await boot();
    await db().update(t.agents).set({ enabled: false }).where(eq(t.agents.workspaceId, workspaceId));
    const enabled = await makeAgents(h, 2);
    const disabled = await makeAgent(h, 'agent', { enabled: false });
    const before = await tableSizes();

    for (const [payload, expected] of [
      [{ agentId: disabled.id }, [disabled.id]],
      [{ all: true }, enabled.map((a) => a.id)],
    ] as const) {
      const { pr } = await setupPr();
      const body = await start(h, pr.id, payload);
      expect(body.multi_agent_run_id).toBeNull();
      expect(body.runs.map((r) => r.agent_id).sort()).toEqual([...expected].sort());
      await finished(
        pr.id,
        body.runs.map((r) => r.run_id),
      );
      const rows = await rowsOf(pr.id);
      expect(rows.map((r) => [r.multiAgentRunId, r.status])).toEqual(expected.map(() => [null, 'done']));
    }

    expect((await tableSizes()).parents).toBe(before.parents);
  });

  it('AC-045: the trace of a completed run has tokens, cost, grounding summary and each drop reason', async () => {
    const h = await boot();
    const { pr } = await setupPr();
    const agent = await makeAgent(h);

    const body = await start(h, pr.id, { agentIds: [agent.id] });
    const runId = body.runs[0]!.run_id;
    await finished(pr.id, [runId]);

    const trace = await get(h, `/runs/${runId}/trace`);
    expect(trace.stats).toMatchObject({
      tokens_in: 100,
      tokens_out: 50,
      cost_usd: 0.001,
      grounding: '1/3 passed',
    });
    const drops = trace.log
      .map((l: { msg: string }) => l.msg)
      .filter((msg: string) => msg.startsWith('grounding dropped'));
    expect(drops).toEqual([
      expect.stringMatching(/^grounding dropped "Phantom line": .*999/),
      expect.stringMatching(/^grounding dropped "Phantom file": .*src\/nope\.ts/),
    ]);
  });

  // Keep last: booting an app fails every queued/running row in the database (server/INSIGHTS.md).
  it('AC-037/EC-10: on start, runs left queued or running become failed; finished runs stay as they are', async () => {
    const { pr } = await setupPr();
    const [parent] = await db().insert(t.multiAgentRuns).values({ workspaceId, prId: pr.id }).returning();
    const left = (status: string, extra: { multiAgentRunId?: string; error?: string } = {}) => ({
      id: randomUUID(),
      workspaceId,
      prId: pr.id,
      status,
      ...extra,
    });
    const rows = [
      left('queued', { multiAgentRunId: parent!.id }),
      left('running', { multiAgentRunId: parent!.id }),
      left('queued'),
      left('running'),
      left('done', { multiAgentRunId: parent!.id }),
      left('failed', { error: 'quota exceeded' }),
      left('cancelled', { error: 'Cancelled by user' }),
    ];
    await db().insert(t.agentRuns).values(rows);

    const h = await boot();

    const history: { run_id: string; status: string; error: string | null }[] = await get(
      h,
      `/pulls/${pr.id}/runs`,
    );
    const byId = new Map(history.map((r) => [r.run_id, r]));
    expect(rows.map((r) => [byId.get(r.id)!.status, byId.get(r.id)!.error])).toEqual([
      ['failed', INTERRUPTED],
      ['failed', INTERRUPTED],
      ['failed', INTERRUPTED],
      ['failed', INTERRUPTED],
      ['done', null],
      ['failed', 'quota exceeded'],
      ['cancelled', 'Cancelled by user'],
    ]);
    expect(await get(h, `/pulls/${pr.id}/runs/active`)).toEqual([]);
  });
});
