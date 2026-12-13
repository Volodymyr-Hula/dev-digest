import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type {
  EvalCaseResult,
  EvalComparison,
  EvalRunDetail,
  EvalRunRecord,
  LLMProvider,
  ModelInfo,
  Review,
  StructuredRequest,
  StructuredResult,
  CompletionRequest,
  CompletionResult,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

/**
 * Agent evals: set runs, single-case runs, cancel, reaper, snapshot, dataset
 * versions, compare, on real Postgres (spec: specs/agent-evals.md AC-033,
 * AC-041, AC-042, AC-044, AC-046..AC-053, AC-058..AC-062, AC-075, AC-091,
 * NFR-02, AC-101). No test calls a real model: the LLM is either
 * `MockLLMProvider` (answers at once) or `GateLLM` below (waits for the test).
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[evals-runs] Docker not available - skipping integration tests.');
}

const MISSING = '00000000-0000-4000-8000-000000000000';

// ---------------------------------------------------------------- fakes

type Respond = (prompt: string) => Review;

const finding = (file: string, start: number, end = start) => ({
  id: `f-${file}-${start}`,
  severity: 'WARNING' as const,
  category: 'bug' as const,
  title: `Problem in ${file}`,
  file,
  start_line: start,
  end_line: end,
  rationale: 'because',
  confidence: 0.9,
});

const review = (findings: ReturnType<typeof finding>[]): Review => ({
  verdict: 'comment',
  summary: 'ok',
  score: 80,
  findings,
});

/** Every file named in the prompt's diff. */
const filesIn = (prompt: string): string[] => [
  ...new Set([...prompt.matchAll(/diff --git a\/(\S+) b\//g)].map((m) => m[1]!)),
];

/** Reports one problem on line 2 of every file in the diff. */
const reportsLine2: Respond = (p) => review(filesIn(p).map((f) => finding(f, 2)));
const reportsNothing: Respond = () => review([]);

/**
 * An LLM whose calls can be held back until the test releases them. `started`
 * counts calls that began (also the held ones), `prompts` keeps what each call
 * was asked, in start order.
 */
class GateLLM implements LLMProvider {
  readonly id = 'openai' as const;
  started = 0;
  finished = 0;
  prompts: string[] = [];
  private passing = Infinity;
  private gate: Promise<void> = Promise.resolve();
  private open: () => void = () => {};

  constructor(public respond: Respond = reportsLine2) {}

  /** Calls after the next `passing` ones wait until `release()`. */
  block(passing = 0): void {
    this.passing = this.started + passing;
    this.gate = new Promise<void>((resolve) => (this.open = resolve));
  }
  release(): void {
    this.passing = Infinity;
    this.open();
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const n = this.started++;
    const prompt = req.messages.map((m) => m.content).join('\n');
    this.prompts.push(prompt);
    if (n >= this.passing) await this.gate;
    this.finished++;
    const data = this.respond(prompt);
    return {
      data: data as unknown as T,
      model: req.model,
      tokensIn: 10,
      tokensOut: 5,
      costUsd: 0.001,
      raw: JSON.stringify(data),
      attempts: 1,
    };
  }
  async listModels(): Promise<ModelInfo[]> {
    return [];
  }
  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return { text: '', model: req.model, tokensIn: 0, tokensOut: 0, costUsd: 0 };
  }
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(() => []);
  }
}

/** `MockLLMProvider` answering every call with the same review. */
const mockLlm = (findings: ReturnType<typeof finding>[] = []) =>
  new MockLLMProvider('openai', { structured: review(findings) });

/** Resolves with the message that ends the executor of a run; a stand-in for `req.log`. */
function captureLog() {
  let end!: (message: string) => void;
  const ended = new Promise<string>((resolve) => (end = resolve));
  const logger = {
    info: (_o: Record<string, unknown>, msg?: string) => {
      if (msg === 'eval run finished' || msg?.startsWith('eval run stopped')) end(msg);
    },
    warn: () => {},
    error: (_o: Record<string, unknown>, msg?: string) => end(`ERROR: ${msg}`),
  };
  return { logger, ended };
}

async function waitFor<T>(
  what: string,
  probe: () => Promise<T | false | undefined | null>,
  timeoutMs = 10_000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const got = await probe();
    if (got) return got;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

// ---------------------------------------------------------------- data

const diffFor = (file: string, marker: string) =>
  [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    '@@ -1,2 +1,3 @@',
    ' const a = 1;',
    `+const ${marker} = risky(input);`,
    ' export {};',
  ].join('\n');

interface CaseOpts {
  name: string;
  file?: string;
  marker?: string;
  type?: 'must_find' | 'must_not_flag';
  title?: string | null;
}
const caseBody = (o: CaseOpts) => {
  const file = o.file ?? 'src/a.ts';
  return {
    name: o.name,
    input_diff: diffFor(file, o.marker ?? 'x'),
    input_meta: { title: o.title ?? null, body: null },
    expected_output: { type: o.type ?? 'must_find', file, start_line: 2, end_line: 2 },
    notes: null,
  };
};

type Overrides = NonNullable<Parameters<typeof buildApp>[0]['overrides']>;

d('agent evals - runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;
  const cleanup: (() => Promise<void> | void)[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterEach(async () => {
    for (const fn of cleanup.splice(0).reverse()) await fn();
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const db = () => pg.handle.db;

  async function appWith(llm: LLMProvider, extra: Overrides = {}) {
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: db(),
      overrides: {
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        llm: { openai: llm },
        ...extra,
      },
    });
    cleanup.push(async () => {
      if (llm instanceof GateLLM) llm.release();
      await app.close();
    });
    return app;
  }
  type App = Awaited<ReturnType<typeof appWith>>;

  const post = (app: App, url: string, payload?: unknown) =>
    app.inject({ method: 'POST', url, ...(payload === undefined ? {} : { payload }) });
  const put = (app: App, url: string, payload: unknown) =>
    app.inject({ method: 'PUT', url, payload: payload as object });
  const get = (app: App, url: string) => app.inject({ method: 'GET', url });
  const del = (app: App, url: string) => app.inject({ method: 'DELETE', url });

  async function newAgent(app: App, over: Record<string, unknown> = {}): Promise<string> {
    const res = await post(app, '/agents', {
      name: `Evals agent ${seq++}`,
      provider: 'openai',
      model: 'model-one',
      system_prompt: 'You review code.',
      ...over,
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  async function newCase(app: App, agentId: string, o: CaseOpts): Promise<string> {
    const res = await post(app, `/agents/${agentId}/eval-cases`, caseBody(o));
    expect(res.statusCode).toBe(200);
    return res.json().id as string;
  }

  async function newDraft(agentId: string, o: CaseOpts): Promise<string> {
    const body = caseBody(o);
    const [row] = await db()
      .insert(t.evalCases)
      .values({
        workspaceId,
        ownerKind: 'agent',
        ownerId: agentId,
        name: body.name,
        status: 'draft',
        inputDiff: body.input_diff,
        inputMeta: body.input_meta,
        expectedOutput: body.expected_output,
        contentHash: `draft-${seq++}`,
      })
      .returning({ id: t.evalCases.id });
    return row!.id;
  }

  async function newSkill(app: App, name: string, body: string, enabled = true): Promise<string> {
    const res = await post(app, '/skills', { name, type: 'rubric', body, enabled });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  const linkSkills = async (app: App, agentId: string, skillIds: string[]) => {
    const res = await post(app, `/agents/${agentId}/skills`, { skill_ids: skillIds });
    expect(res.statusCode).toBe(200);
  };

  async function startRun(app: App, agentId: string, trials = 1): Promise<EvalRunRecord> {
    const res = await post(app, `/agents/${agentId}/eval-runs`, { trials });
    expect(res.statusCode).toBe(200);
    return res.json() as EvalRunRecord;
  }

  const runDetail = async (app: App, runId: string) =>
    (await get(app, `/eval-runs/${runId}`)).json() as EvalRunDetail;

  async function finished(app: App, runId: string): Promise<EvalRunDetail> {
    return waitFor(`run ${runId} to leave running`, async () => {
      const run = await runDetail(app, runId);
      return run.status === 'running' ? false : run;
    });
  }

  /** Backdate a run so that "older" and "newer" do not depend on the clock. */
  const backdate = (runId: string, daysAgo: number) =>
    db()
      .update(t.evalRuns)
      .set({ ranAt: sql`now() - make_interval(days => ${daysAgo})` })
      .where(eq(t.evalRuns.id, runId));

  const count = async (table: typeof t.agentRuns | typeof t.reviews) =>
    Number((await db().select({ n: sql<number>`count(*)` }).from(table))[0]!.n);

  // ------------------------------------------------------------ start

  it('AC-041, AC-042, NFR-02: POST answers while the model is blocked; the run freezes active cases and the enabled skills by name', async () => {
    const llm = new GateLLM();
    const app = await appWith(llm);
    const agentId = await newAgent(app, { system_prompt: 'FROZEN-PROMPT' });
    const zeta = await newSkill(app, 'zeta-rule', 'ZETA-BODY');
    const alpha = await newSkill(app, 'alpha-rule', 'ALPHA-BODY');
    const off = await newSkill(app, 'mid-rule', 'OFF-BODY', false);
    await linkSkills(app, agentId, [zeta, off, alpha]);

    const c1 = await newCase(app, agentId, { name: 'one', file: 'src/one.ts', marker: 'm1' });
    const c2 = await newCase(app, agentId, { name: 'two', file: 'src/two.ts', marker: 'm2' });
    const draft = await newDraft(agentId, { name: 'draft one', file: 'src/draft.ts' });

    llm.block();
    const run = await startRun(app, agentId, 2);

    // Expected: the response came back although no model call has returned.
    expect(llm.finished).toBe(0);
    expect(run).toMatchObject({
      status: 'running',
      trials: 2,
      cases_total: 2,
      executions_total: 4,
      executions_done: 0,
      dataset_version: 1,
      agent_version: 1,
      provider: 'openai',
      model: 'model-one',
    });

    // Expected: the snapshot holds the two active cases in full, never the draft.
    const [stored] = await db().select().from(t.evalRuns).where(eq(t.evalRuns.id, run.id));
    expect(stored!.snapshot.map((s) => s.id).sort()).toEqual([c1, c2].sort());
    expect(stored!.snapshot.find((s) => s.id === c1)).toMatchObject({
      name: 'one',
      input_diff: diffFor('src/one.ts', 'm1'),
      input_meta: { title: null, body: null },
      expected_output: { type: 'must_find', file: 'src/one.ts', start_line: 2, end_line: 2 },
    });
    expect(stored!.snapshot.map((s) => s.id)).not.toContain(draft);

    // Expected: config = the agent's prompt and its enabled skills, by name; the disabled one is absent.
    const detail = await runDetail(app, run.id);
    expect(detail.config).toMatchObject({
      provider: 'openai',
      model: 'model-one',
      system_prompt: 'FROZEN-PROMPT',
    });
    expect(detail.config.skills.map((s) => ({ id: s.id, name: s.name, body: s.body, version: s.version }))).toEqual([
      { id: alpha, name: 'alpha-rule', body: 'ALPHA-BODY', version: 1 },
      { id: zeta, name: 'zeta-rule', body: 'ZETA-BODY', version: 1 },
    ]);

    // Expected: the model sees the skills in the same order and never the disabled one.
    await waitFor('model calls to start', async () => llm.started >= 3);
    for (const p of llm.prompts) {
      expect(p).toContain('FROZEN-PROMPT');
      expect(p).toContain('ALPHA-BODY');
      expect(p.indexOf('ALPHA-BODY')).toBeLessThan(p.indexOf('ZETA-BODY'));
      expect(p).not.toContain('OFF-BODY');
    }
    llm.release();
    expect((await finished(app, run.id)).status).toBe('completed');
  });

  it('AC-048: a run without active cases is 409 "no active cases", also when only drafts exist; unknown agent is 404', async () => {
    const llm = new GateLLM();
    const app = await appWith(llm);
    const agentId = await newAgent(app);

    const empty = await post(app, `/agents/${agentId}/eval-runs`, { trials: 1 });
    expect(empty.statusCode).toBe(409);
    expect(empty.json().error.message).toContain('no active cases');

    await newDraft(agentId, { name: 'only a draft' });
    const draftsOnly = await post(app, `/agents/${agentId}/eval-runs`, { trials: 1 });
    expect(draftsOnly.statusCode).toBe(409);
    expect(draftsOnly.json().error.message).toContain('no active cases');

    expect((await post(app, `/agents/${MISSING}/eval-runs`, { trials: 1 })).statusCode).toBe(404);
    expect(await db().select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId))).toHaveLength(0);
    expect(llm.started).toBe(0);
  });

  it('AC-046, AC-047: dataset version is reused for equal content (v1 -> v2 -> v1) and a new content gets highest + 1', async () => {
    const app = await appWith(mockLlm());
    const agentId = await newAgent(app);
    const a = await newCase(app, agentId, { name: 'a', file: 'src/a.ts', marker: 'ma' });
    await newCase(app, agentId, { name: 'b', file: 'src/b.ts', marker: 'mb' });

    const versionOfNextRun = async () => {
      const run = await startRun(app, agentId);
      await finished(app, run.id);
      return run.dataset_version;
    };

    // Expected: first content = v1.
    expect(await versionOfNextRun()).toBe(1);
    // Expected: a third case is new content = highest + 1.
    const c = await newCase(app, agentId, { name: 'c', file: 'src/c.ts', marker: 'mc' });
    expect(await versionOfNextRun()).toBe(2);
    // Expected: removing it returns to the earlier content, so v1 again (not v3).
    expect((await del(app, `/eval-cases/${c}`)).statusCode).toBe(200);
    expect(await versionOfNextRun()).toBe(1);
    // Expected: a content nobody ran before is highest (2) + 1, not "latest + 1".
    expect((await put(app, `/eval-cases/${a}`, caseBody({ name: 'a', file: 'src/a.ts', marker: 'changed' }))).statusCode).toBe(200);
    expect(await versionOfNextRun()).toBe(3);

    // Expected: history is newest first and carries the versions.
    const history = (await get(app, `/agents/${agentId}/eval-runs`)).json() as EvalRunRecord[];
    expect(history.map((r) => r.dataset_version)).toEqual([3, 1, 2, 1]);
  });

  it('AC-049: two parallel POSTs give one 200 and one 409; one run row; a finished run frees the slot', async () => {
    const llm = new GateLLM();
    const app = await appWith(llm);
    const agentId = await newAgent(app);
    await newCase(app, agentId, { name: 'a' });
    llm.block();

    const [r1, r2] = await Promise.all([
      post(app, `/agents/${agentId}/eval-runs`, { trials: 1 }),
      post(app, `/agents/${agentId}/eval-runs`, { trials: 1 }),
    ]);
    // Expected: exactly one accepted, the other refused with 409.
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
    const accepted = (r1.statusCode === 200 ? r1 : r2).json() as EvalRunRecord;
    expect((await db().select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId)))).toHaveLength(1);

    llm.release();
    await finished(app, accepted.id);
    // Expected: once it finished, the agent can start the next run.
    expect((await post(app, `/agents/${agentId}/eval-runs`, { trials: 1 })).statusCode).toBe(200);
  });

  // ------------------------------------------------------------ in progress

  it('AC-044: edits to cases, skill and agent while a run is in progress never reach the model or the results', async () => {
    const llm = new GateLLM();
    const app = await appWith(llm);
    const agentId = await newAgent(app, { system_prompt: 'OLD-PROMPT' });
    const skillId = await newSkill(app, 'edit-me', 'OLD-SKILL');
    await linkSkills(app, agentId, [skillId]);
    const ids: string[] = [];
    for (const n of [1, 2, 3, 4]) {
      ids.push(await newCase(app, agentId, { name: `case ${n}`, file: `src/c${n}.ts`, marker: `old${n}` }));
    }

    llm.block();
    const run = await startRun(app, agentId);
    // Concurrency is 3: the fourth case has not been sent to the model yet.
    await waitFor('three model calls', async () => llm.started === 3);

    // Edit case 4 (not sent yet), delete case 3 (in flight), change skill and agent.
    expect((await put(app, `/eval-cases/${ids[3]}`, caseBody({ name: 'case 4 renamed', file: 'src/c4.ts', marker: 'NEW4' }))).statusCode).toBe(200);
    expect((await del(app, `/eval-cases/${ids[2]}`)).statusCode).toBe(200);
    expect((await put(app, `/skills/${skillId}`, { body: 'NEW-SKILL' })).statusCode).toBe(200);
    expect((await put(app, `/agents/${agentId}`, { system_prompt: 'NEW-PROMPT', model: 'model-two' })).statusCode).toBe(200);
    expect((await del(app, `/skills/${skillId}`)).statusCode).toBe(200);

    llm.release();
    const detail = await finished(app, run.id);

    // Expected: the four prompts carry the captured text and nothing of the edits.
    expect(llm.prompts).toHaveLength(4);
    for (const p of llm.prompts) {
      expect(p).toContain('OLD-PROMPT');
      expect(p).toContain('OLD-SKILL');
      expect(p).not.toContain('NEW-PROMPT');
      expect(p).not.toContain('NEW-SKILL');
      expect(p).not.toContain('NEW4');
    }
    expect(llm.prompts.some((p) => p.includes('old4'))).toBe(true);
    expect(llm.prompts.some((p) => p.includes('old3'))).toBe(true);

    // Expected: the run is complete over all four captured cases, with the captured config.
    expect(detail.status).toBe('completed');
    expect(detail.cases_scored).toBe(4);
    expect(detail.model).toBe('model-one');
    expect(detail.config.system_prompt).toBe('OLD-PROMPT');
    expect(detail.config.model).toBe('model-one');
    expect(detail.results.map((r) => r.case_name).sort()).toEqual(['case 1', 'case 2', 'case 3', 'case 4']);
    const fourth = detail.results.find((r) => r.case_id === ids[3])!;
    expect(fourth.input_diff).toContain('old4');
    expect(fourth.input_diff).not.toContain('NEW4');
    // Expected: the edited case is flagged stale; the deleted one has nothing to compare with.
    expect(fourth.stale).toBe(true);
    expect(detail.results.find((r) => r.case_id === ids[2])!.stale).toBe(false);
  });

  it('AC-050: executions_done counts finished executions out of the total while the run is in progress', async () => {
    const llm = new GateLLM();
    const app = await appWith(llm);
    const agentId = await newAgent(app);
    for (const n of [1, 2, 3, 4]) await newCase(app, agentId, { name: `c${n}`, file: `src/c${n}.ts` });

    llm.block(3);
    const run = await startRun(app, agentId);
    // Expected: three executions went through, the fourth is held -> 3 of 4, still running.
    const midway = await waitFor('3 of 4 executions', async () => {
      const r = await runDetail(app, run.id);
      return r.executions_done === 3 ? r : false;
    });
    expect(midway.status).toBe('running');
    expect(midway.executions_total).toBe(4);

    llm.release();
    const done = await finished(app, run.id);
    expect(done.status).toBe('completed');
    expect(done.executions_done).toBe(4);
  });

  it('AC-051, AC-052: Cancel stops further executions; the late finish keeps status cancelled and stores no metrics', async () => {
    const llm = new GateLLM();
    const app = await appWith(llm);
    const agentId = await newAgent(app);
    for (const n of [1, 2, 3, 4, 5]) await newCase(app, agentId, { name: `c${n}`, file: `src/c${n}.ts` });

    llm.block();
    const { logger, ended } = captureLog();
    const run = await app.container.evalsService.startRun(workspaceId, agentId, { trials: 1 }, logger);
    await waitFor('three model calls', async () => llm.started === 3);

    const cancelled = await post(app, `/eval-runs/${run.id}/cancel`);
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toMatchObject({ id: run.id, status: 'cancelled' });

    llm.release();
    // Expected: the executor ends as "stopped", i.e. it did not finish the run.
    expect(await ended).toMatch(/^eval run stopped/);

    // Expected: no call beyond the three in flight; status stays cancelled with no metrics.
    expect(llm.started).toBe(3);
    const after = await runDetail(app, run.id);
    expect(after).toMatchObject({
      status: 'cancelled',
      recall: null,
      precision: null,
      citation_accuracy: null,
      cases_scored: 0,
      cases_passed: 0,
    });
    expect(after.duration_ms).not.toBeNull();
  });

  it('AC-052: cancelling a finished run leaves it as it is', async () => {
    const app = await appWith(mockLlm([finding('src/a.ts', 2)]));
    const agentId = await newAgent(app);
    await newCase(app, agentId, { name: 'a' });
    const run = await startRun(app, agentId);
    const before = await finished(app, run.id);
    expect(before.status).toBe('completed');

    const res = await post(app, `/eval-runs/${run.id}/cancel`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'completed', recall: 1 });
    expect(await runDetail(app, run.id)).toEqual(before);
    expect((await post(app, `/eval-runs/${MISSING}/cancel`)).statusCode).toBe(404);
  });

  it('AC-053: a new app marks eval runs left running (set and single) as failed and leaves finished ones', async () => {
    const app1 = await appWith(mockLlm([finding('src/a.ts', 2)]));
    const agentId = await newAgent(app1);
    await newCase(app1, agentId, { name: 'a' });
    const doneRun = await startRun(app1, agentId);
    await finished(app1, doneRun.id);

    const stale = (kind: 'set' | 'single', over: Partial<typeof t.evalRuns.$inferInsert> = {}) => ({
      workspaceId,
      agentId,
      kind,
      status: 'running' as const,
      agentVersion: 1,
      provider: 'openai',
      model: 'model-one',
      config: { provider: 'openai', model: 'model-one', strategy: 'auto', system_prompt: 'p', skills: [] },
      snapshot: [],
      skillsHash: 'h',
      datasetFingerprint: `fp-${seq++}`,
      datasetVersion: kind === 'set' ? 7 : null,
      trials: 1,
      executionsTotal: 1,
      ...over,
    });
    const inserted = await db()
      .insert(t.evalRuns)
      .values([stale('set'), stale('single')])
      .returning({ id: t.evalRuns.id });
    const ids = inserted.map((r) => r.id);

    // The first app is already up: its boot reaper has run, so these two stay running.
    expect((await db().select().from(t.evalRuns).where(inArray(t.evalRuns.id, ids))).map((r) => r.status)).toEqual(['running', 'running']);

    const app2 = await appWith(mockLlm());
    const rows = await db().select().from(t.evalRuns).where(inArray(t.evalRuns.id, ids));
    expect(rows.map((r) => r.status)).toEqual(['failed', 'failed']);
    for (const r of rows) expect(r.error).toMatch(/Interrupted/);

    // Expected: the failed set run is visible with its reason; the completed run is untouched.
    const failedSet = rows.find((r) => r.kind === 'set')!;
    expect(await runDetail(app2, failedSet.id)).toMatchObject({ status: 'failed', error: failedSet.error });
    expect((await runDetail(app2, doneRun.id)).status).toBe('completed');
    // Expected: the agent can start a run again.
    expect((await post(app2, `/agents/${agentId}/eval-runs`, { trials: 1 })).statusCode).toBe(200);
    const newest = (await get(app2, `/agents/${agentId}/eval-runs`)).json()[0] as EvalRunRecord;
    await finished(app2, newest.id);
  });

  // ------------------------------------------------------------ single-case runs

  it('AC-058, AC-059: a single run of a draft and of an active case makes one model call each and stays out of history, dashboards and run reads', async () => {
    const llm = mockLlm([finding('src/a.ts', 2)]);
    const app = await appWith(llm);
    const agentId = await newAgent(app);
    const active = await newCase(app, agentId, { name: 'active' });
    const draft = await newDraft(agentId, { name: 'draft' });

    // A set run first, so that a leaking single run would be the newest run.
    const setRun = await startRun(app, agentId);
    await finished(app, setRun.id);
    const callsAfterSet = llm.calls.length;

    const first = await post(app, `/eval-cases/${active}/run`);
    expect(first.statusCode).toBe(200);
    expect(llm.calls.length).toBe(callsAfterSet + 1);
    const second = await post(app, `/eval-cases/${draft}/run`);
    expect(second.statusCode).toBe(200);
    expect(llm.calls.length).toBe(callsAfterSet + 2);

    // Expected: one trial, scored against the case, produced by a single run.
    const result = second.json() as EvalCaseResult;
    expect(result).toMatchObject({ kind: 'single', case_id: draft, status: 'passed' });
    expect(result.trials).toHaveLength(1);
    expect((first.json() as EvalCaseResult).case_id).toBe(active);

    // Expected: the stored single runs exist, but nothing that lists set runs shows them.
    const singles = await db().select().from(t.evalRuns).where(and(eq(t.evalRuns.agentId, agentId), eq(t.evalRuns.kind, 'single')));
    expect(singles).toHaveLength(2);
    const history = (await get(app, `/agents/${agentId}/eval-runs`)).json() as EvalRunRecord[];
    expect(history.map((r) => r.id)).toEqual([setRun.id]);

    const agentDash = (await get(app, `/agents/${agentId}/eval-dashboard?days=90`)).json();
    expect(agentDash.runs.map((r: EvalRunRecord) => r.id)).toEqual([setRun.id]);
    expect(agentDash.trend.map((p: { run_id: string }) => p.run_id)).toEqual([setRun.id]);
    expect(agentDash.latest.id).toBe(setRun.id);
    expect(agentDash.running).toBeNull();

    const dash = (await get(app, '/eval-dashboard')).json();
    const row = dash.agents.find((a: { agent_id: string }) => a.agent_id === agentId);
    expect(row.latest.id).toBe(setRun.id);
    expect(row.recall_series).toEqual([1]);
    const singleIds = singles.map((s) => s.id);
    for (const id of singleIds) {
      expect(dash.recent_runs.map((r: EvalRunRecord) => r.id)).not.toContain(id);
      // Expected: a single run is not a run for GET /eval-runs/:id, cancel or compare.
      expect((await get(app, `/eval-runs/${id}`)).statusCode).toBe(404);
      expect((await post(app, `/eval-runs/${id}/cancel`)).statusCode).toBe(404);
      expect((await get(app, `/eval-runs/compare?base=${setRun.id}&target=${id}`)).statusCode).toBe(404);
    }

    // Expected: the case itself shows the single run as its last result.
    const reread = (await get(app, `/eval-cases/${draft}`)).json();
    expect(reread.last_result).toMatchObject({ kind: 'single', status: 'passed' });
  });

  it('AC-060: set and single eval runs write no agent_runs or reviews rows', async () => {
    const app = await appWith(mockLlm([finding('src/a.ts', 2)]));
    const agentId = await newAgent(app);
    const caseId = await newCase(app, agentId, { name: 'a' });
    const before = { agentRuns: await count(t.agentRuns), reviews: await count(t.reviews) };

    const run = await startRun(app, agentId, 2);
    await finished(app, run.id);
    expect((await post(app, `/eval-cases/${caseId}/run`)).statusCode).toBe(200);

    // Expected: the model was called (the run has results) yet the review tables are unchanged.
    expect((await runDetail(app, run.id)).results).toHaveLength(1);
    expect(await count(t.agentRuns)).toBe(before.agentRuns);
    expect(await count(t.reviews)).toBe(before.reviews);
    const perAgent = await db().select().from(t.agentRuns).where(eq(t.agentRuns.agentId, agentId));
    expect(perAgent).toHaveLength(0);
  });

  // ------------------------------------------------------------ agent delete

  it('AC-061, AC-062: deleting an agent removes its cases, runs and results and stops a run in progress; other agents keep theirs', async () => {
    const llm = new GateLLM();
    const app = await appWith(llm);
    const agentId = await newAgent(app);
    const otherId = await newAgent(app);
    await newCase(app, otherId, { name: 'other case' });
    const otherRun = await startRun(app, otherId);
    await finished(app, otherRun.id);

    for (const n of [1, 2, 3, 4, 5]) await newCase(app, agentId, { name: `c${n}`, file: `src/c${n}.ts` });
    // A finished run (results exist), then one that is blocked.
    const firstRun = await startRun(app, agentId);
    await finished(app, firstRun.id);
    const startedBefore = llm.started;
    llm.block();
    const { logger, ended } = captureLog();
    const run = await app.container.evalsService.startRun(workspaceId, agentId, { trials: 1 }, logger);
    await waitFor('three model calls of the second run', async () => llm.started === startedBefore + 3);

    const res = await del(app, `/agents/${agentId}`);
    expect(res.statusCode).toBe(200);
    llm.release();
    expect(await ended).toMatch(/^eval run stopped/);

    // Expected: no execution was started for the deleted agent's run after the delete.
    expect(llm.started).toBe(startedBefore + 3);
    // Expected: all three tables are empty for the agent.
    const runsLeft = await db().select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId));
    expect(runsLeft).toHaveLength(0);
    expect(await db().select().from(t.evalCases).where(eq(t.evalCases.ownerId, agentId))).toHaveLength(0);
    expect(await db().select().from(t.evalRunResults).where(inArray(t.evalRunResults.runId, [firstRun.id, run.id]))).toHaveLength(0);
    expect((await get(app, `/eval-runs/${firstRun.id}`)).statusCode).toBe(404);
    expect((await get(app, `/agents/${agentId}/eval-runs`)).statusCode).toBe(404);

    // Expected: the other agent's data is intact.
    expect(await db().select().from(t.evalCases).where(eq(t.evalCases.ownerId, otherId))).toHaveLength(1);
    expect((await runDetail(app, otherRun.id)).results).toHaveLength(1);
  });

  // ------------------------------------------------------------ results

  it('AC-033: deleting a case keeps the past run: its detail and metrics do not change', async () => {
    const app = await appWith(mockLlm([finding('src/a.ts', 2)]));
    const agentId = await newAgent(app);
    const a = await newCase(app, agentId, { name: 'keep a', file: 'src/a.ts', marker: 'ka' });
    await newCase(app, agentId, { name: 'keep b', file: 'src/b.ts', marker: 'kb', type: 'must_not_flag' });
    const run = await startRun(app, agentId);
    const before = await finished(app, run.id);
    expect(before.results).toHaveLength(2);

    expect((await del(app, `/eval-cases/${a}`)).statusCode).toBe(200);

    // Expected: the run's detail is byte-for-byte the same, including the deleted case's result.
    expect(await runDetail(app, run.id)).toEqual(before);
    const history = (await get(app, `/agents/${agentId}/eval-runs`)).json() as EvalRunRecord[];
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ recall: before.recall, precision: before.precision, cases_total: 2, cases_scored: 2 });
    expect((await get(app, `/eval-cases/${a}`)).statusCode).toBe(404);
  });

  it('AC-075: a dropped finding is stored with its range and reason, and counted as an invalid citation', async () => {
    // line 2 is inside the hunk (kept); line 99 is not (dropped by grounding).
    const app = await appWith(mockLlm([finding('src/a.ts', 2), finding('src/a.ts', 99, 100)]));
    const agentId = await newAgent(app);
    await newCase(app, agentId, { name: 'grounded' });
    const run = await startRun(app, agentId);
    const detail = await finished(app, run.id);

    // Expected: citation accuracy = kept / (kept + dropped) = 1 / 2; recall counts the kept finding only.
    expect(detail).toMatchObject({ status: 'completed', invalid_citations: 1, citation_accuracy: 0.5, recall: 1 });
    const findings = detail.results[0]!.trials[0]!.findings;
    const dropped = findings.find((f) => f.outcome === 'invalid_citation')!;
    expect(dropped).toMatchObject({ file: 'src/a.ts', start_line: 99, end_line: 100 });
    expect(dropped.drop_reason).toEqual(expect.any(String));
    expect(dropped.drop_reason!.length).toBeGreaterThan(0);
    const kept = findings.find((f) => f.outcome === 'matched')!;
    expect(kept).toMatchObject({ start_line: 2, end_line: 2, drop_reason: null });
  });

  it('AC-091: skills_changed marks a run whose skills differ while the prompt version is the same', async () => {
    const app = await appWith(mockLlm());
    const agentId = await newAgent(app);
    const skillId = await newSkill(app, 'changing-rule', 'FIRST TEXT');
    await linkSkills(app, agentId, [skillId]);
    await newCase(app, agentId, { name: 'a' });

    const runOnce = async () => {
      const run = await startRun(app, agentId);
      await finished(app, run.id);
      return run;
    };
    const first = await runOnce();
    // Skill text changes, the agent version does not.
    expect((await put(app, `/skills/${skillId}`, { body: 'SECOND TEXT' })).statusCode).toBe(200);
    const second = await runOnce();
    const third = await runOnce();
    // Both change: the agent version differs, so the prompt version already explains the change.
    expect((await put(app, `/skills/${skillId}`, { body: 'THIRD TEXT' })).statusCode).toBe(200);
    expect((await put(app, `/agents/${agentId}`, { system_prompt: 'A new prompt' })).statusCode).toBe(200);
    const fourth = await runOnce();

    const history = (await get(app, `/agents/${agentId}/eval-runs`)).json() as EvalRunRecord[];
    const flag = (id: string) => history.find((r) => r.id === id)!.skills_changed;
    // Expected: false for the first run (no previous one), true only for the run after a skill-only change.
    expect([first.id, second.id, third.id, fourth.id].map(flag)).toEqual([false, true, false, false]);
    expect(history.find((r) => r.id === fourth.id)!.agent_version).toBe(2);
  });

  // ------------------------------------------------------------ compare

  it('AC-101: compare takes the older run as base in either order, with deltas on common cases and the config change', async () => {
    const llm = new GateLLM(reportsNothing);
    const app = await appWith(llm);
    const agentId = await newAgent(app, { system_prompt: 'BASE-PROMPT' });
    const caseId = await newCase(app, agentId, { name: 'finds it', file: 'src/a.ts' });

    // Run 1: the agent reports nothing (recall 0). Run 2, after a model change: it finds the bug (recall 1).
    const older = await startRun(app, agentId);
    await finished(app, older.id);
    llm.respond = reportsLine2;
    expect((await put(app, `/agents/${agentId}`, { model: 'model-two', system_prompt: 'TARGET-PROMPT' })).statusCode).toBe(200);
    const newer = await startRun(app, agentId);
    await finished(app, newer.id);
    await backdate(older.id, 2);
    await backdate(newer.id, 1);

    for (const [a, b] of [
      [older.id, newer.id],
      [newer.id, older.id],
    ] as const) {
      const res = await get(app, `/eval-runs/compare?base=${a}&target=${b}`);
      expect(res.statusCode).toBe(200);
      const cmp = res.json() as EvalComparison;
      // Expected: the same answer whichever id came first; the older run is the base.
      expect(cmp.base.id).toBe(older.id);
      expect(cmp.target.id).toBe(newer.id);
      expect(cmp).toMatchObject({
        common_cases: 1,
        dataset_mismatch: false,
        base_metrics: { recall: 0 },
        target_metrics: { recall: 1 },
        deltas_pp: { recall: 100 },
        base_prompt: 'BASE-PROMPT',
        target_prompt: 'TARGET-PROMPT',
        regressed: [],
        fixed: [{ case_id: caseId, name: 'finds it' }],
      });
      expect(cmp.config_changes).toContainEqual({ kind: 'model', from: 'model-one', to: 'model-two' });
    }
  });

  it('AC-101: compare answers 409 for runs of different agents and for a failed or cancelled run, 404 for an unknown run', async () => {
    const app = await appWith(mockLlm([finding('src/a.ts', 2)]));
    const agentA = await newAgent(app);
    const agentB = await newAgent(app);
    await newCase(app, agentA, { name: 'a' });
    await newCase(app, agentB, { name: 'b' });
    const runA1 = await startRun(app, agentA);
    await finished(app, runA1.id);
    const runA2 = await startRun(app, agentA);
    await finished(app, runA2.id);
    const runB = await startRun(app, agentB);
    await finished(app, runB.id);

    // Expected: sanity - two completed runs of one agent compare fine.
    expect((await get(app, `/eval-runs/compare?base=${runA1.id}&target=${runA2.id}`)).statusCode).toBe(200);

    const other = await get(app, `/eval-runs/compare?base=${runA1.id}&target=${runB.id}`);
    expect(other.statusCode).toBe(409);
    expect(other.json().error.code).toBe('conflict');

    // A failed and a cancelled run of agent A.
    const [src] = await db().select().from(t.evalRuns).where(eq(t.evalRuns.id, runA1.id));
    const { id: _id, ...template } = src!;
    const extra = await db()
      .insert(t.evalRuns)
      .values([
        { ...template, status: 'failed', datasetFingerprint: 'x1' },
        { ...template, status: 'cancelled', datasetFingerprint: 'x2' },
      ])
      .returning({ id: t.evalRuns.id });
    for (const { id } of extra) {
      for (const url of [
        `/eval-runs/compare?base=${runA1.id}&target=${id}`,
        `/eval-runs/compare?base=${id}&target=${runA1.id}`,
      ]) {
        expect((await get(app, url)).statusCode).toBe(409);
      }
    }
    expect((await get(app, `/eval-runs/compare?base=${runA1.id}&target=${MISSING}`)).statusCode).toBe(404);
    expect((await get(app, `/eval-runs/compare?base=${runA1.id}&target=nope`)).statusCode).toBe(422);
  });
});
