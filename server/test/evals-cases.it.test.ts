/**
 * Agent evals — cases on real Postgres (spec: specs/agent-evals.md, plan T-017).
 * Covers AC-003…006, 008…014, 025, 026, 028, 029, 080, NFR-01, EC-05, 404 scoping
 * and DELETE of `/findings/:id/eval-case`, `/agents/:id/eval-cases`,
 * `/eval-cases/:id[/confirm|/run]`. The LLM is a fake injected through
 * `overrides.llm`.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, count, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/** New-side lines of this hunk: 10 (context), 11 (added), 12 (context). */
const PATCH = '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,';
const OTHER_PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';
const fileDiff = (path: string, patch = PATCH) =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${patch}`;
const CONFIG = 'src/config.ts';

const STALE_FINDING = 'finding no longer matches the PR diff';
const NO_AGENT = 'agent not found';

/** The fake model: a valid review with no findings. */
const EMPTY_REVIEW = { verdict: 'comment', summary: 'Nothing to report.', score: 95, findings: [] };

const caseInput = (over: Record<string, unknown> = {}) => ({
  name: 'Hardcoded Stripe key',
  input_diff: fileDiff(CONFIG),
  input_meta: { title: 'Add rate limiting', body: 'Closes #471' },
  expected_output: { type: 'must_find', file: CONFIG, start_line: 11, end_line: 11 },
  notes: null,
  ...over,
});

d('agent eval cases (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let seq = 0;

  const db = () => pg.handle.db;

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const [ws] = await db().select().from(t.workspaces);
    workspaceId = ws!.id;
    const [other] = await db().insert(t.workspaces).values({ name: 'Another workspace' }).returning();
    otherWorkspaceId = other!.id;
    const llm = new MockLLMProvider('openai', { structured: EMPTY_REVIEW });
    app = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        github: new MockGitHubClient({ pulls: [] }),
        llm: { openai: llm, openrouter: llm },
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
    const body = res.body ? res.json() : undefined;
    return { status: res.statusCode, body };
  }

  async function createAgent(): Promise<string> {
    const res = await api('POST', '/agents', {
      name: `Eval agent ${seq++}`,
      provider: 'openai',
      model: 'gpt-4.1',
      system_prompt: 'You are a reviewer.',
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  /** An agent in a workspace the API never resolves for a request. */
  async function foreignAgent(): Promise<string> {
    const [agent] = await db()
      .insert(t.agents)
      .values({ workspaceId: otherWorkspaceId, name: `Foreign ${seq++}`, provider: 'openai', model: 'gpt-4.1', systemPrompt: 'p' })
      .returning();
    return agent!.id;
  }

  interface PrOptions {
    workspace?: string;
    title?: string;
    body?: string | null;
    files?: { path: string; patch: string | null }[];
  }
  async function createPr(opts: PrOptions = {}) {
    const ws = opts.workspace ?? workspaceId;
    const name = `evals-cases-${seq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 7,
        title: opts.title ?? 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'a1b2c3d4',
        body: opts.body === undefined ? 'Closes #471.' : opts.body,
        status: 'needs_review',
      })
      .returning();
    const files = opts.files ?? [{ path: CONFIG, patch: PATCH }];
    if (files.length > 0) {
      await db().insert(t.prFiles).values(files.map((f) => ({ prId: pr!.id, path: f.path, patch: f.patch })));
    }
    return pr!;
  }

  interface FindingOptions {
    agentId: string | null;
    prId?: string;
    workspace?: string;
    file?: string;
    start?: number;
    end?: number;
    decision?: 'accept' | 'dismiss' | null;
    prOptions?: PrOptions;
  }
  /** A review of one agent with one finding, optionally accepted / dismissed through the API. */
  async function createFinding(o: FindingOptions) {
    const ws = o.workspace ?? workspaceId;
    const prId = o.prId ?? (await createPr({ ...o.prOptions, workspace: ws })).id;
    const [review] = await db()
      .insert(t.reviews)
      .values({ workspaceId: ws, prId, agentId: o.agentId, kind: 'review', verdict: 'comment', summary: 's', score: 50, model: 'm' })
      .returning();
    const [finding] = await db()
      .insert(t.findings)
      .values({
        reviewId: review!.id,
        file: o.file ?? CONFIG,
        startLine: o.start ?? 11,
        endLine: o.end ?? 11,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded Stripe secret key',
        rationale: 'A live key is committed.',
        confidence: 0.9,
      })
      .returning();
    const findingId = finding!.id;
    let decided: { status: number; body: any } | undefined;
    if (o.decision) decided = await api('POST', `/findings/${findingId}/${o.decision}`);
    return { findingId, reviewId: review!.id, prId, decided };
  }

  const convert = (findingId: string) => api('POST', `/findings/${findingId}/eval-case`);

  /** Bulk-insert cases straight into the table (the limit tests need up to 100). */
  async function fillCases(agentId: string, n: number, status: 'active' | 'draft' = 'active') {
    await db()
      .insert(t.evalCases)
      .values(
        Array.from({ length: n }, (_, i) => ({
          workspaceId,
          ownerKind: 'agent' as const,
          ownerId: agentId,
          name: `bulk ${status} ${i}`,
          status,
          inputDiff: fileDiff(CONFIG),
          inputMeta: { title: null, body: null },
          expectedOutput: { type: 'must_find' as const, file: CONFIG, start_line: 11, end_line: 11 },
          contentHash: `bulk-${seq}-${status}-${i}`,
        })),
      );
  }
  const activeCount = async (agentId: string) => {
    const [row] = await db()
      .select({ n: count() })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.ownerId, agentId), eq(t.evalCases.status, 'active')));
    return row!.n;
  };
  const casesOfFinding = async (findingId: string) =>
    db().select().from(t.evalCases).where(eq(t.evalCases.sourceFindingId, findingId));

  // ---- finding → case ------------------------------------------------------

  describe('POST /findings/:id/eval-case', () => {
    it('accepted finding → active must_find case with the finding range; GET reviews and accept response carry eval_case_id (AC-003, AC-008)', async () => {
      const agentId = await createAgent();
      const f = await createFinding({ agentId, decision: 'accept' });
      // Expected (AC-008): before a case exists, eval_case_id is null in the accept response and in GET reviews.
      expect(f.decided!.body.finding.eval_case_id).toBeNull();
      const before = await api('GET', `/pulls/${f.prId}/reviews`);
      expect(before.body[0].findings[0].eval_case_id).toBeNull();

      const res = await convert(f.findingId);

      // Expected (AC-003): an active must_find case for the producing agent, with the finding's file and lines.
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        owner_kind: 'agent',
        owner_id: agentId,
        status: 'active',
        source_finding_id: f.findingId,
        expected_output: { type: 'must_find', file: CONFIG, start_line: 11, end_line: 11 },
        last_result: null,
      });

      // Expected (AC-008): the review list and the next accept/dismiss response name the case.
      const after = await api('GET', `/pulls/${f.prId}/reviews`);
      expect(after.body[0].findings[0].eval_case_id).toBe(res.body.id);
      const again = await api('POST', `/findings/${f.findingId}/accept`);
      expect(again.body.finding.eval_case_id).toBe(res.body.id);
    });

    it('dismissed finding → draft must_not_flag case with the finding range (AC-004)', async () => {
      const agentId = await createAgent();
      const f = await createFinding({ agentId, decision: 'dismiss', start: 10, end: 12 });

      const res = await convert(f.findingId);

      // Expected (AC-004): draft status, must_not_flag over the finding's range.
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        owner_id: agentId,
        status: 'draft',
        expected_output: { type: 'must_not_flag', file: CONFIG, start_line: 10, end_line: 12 },
      });
      // A dismiss response after conversion also carries the case id.
      const dismissed = await api('POST', `/findings/${f.findingId}/dismiss`);
      expect(dismissed.body.finding.eval_case_id).toBe(res.body.id);
    });

    it('2-file PR → the case diff holds only the finding file and survives deleting pr_files (AC-005)', async () => {
      const agentId = await createAgent();
      const f = await createFinding({
        agentId,
        decision: 'accept',
        prOptions: {
          files: [
            { path: CONFIG, patch: PATCH },
            { path: 'src/other.ts', patch: OTHER_PATCH },
          ],
        },
      });

      const res = await convert(f.findingId);

      // Expected (AC-005): the stored diff is the finding file's patch only.
      expect(res.status).toBe(200);
      expect(res.body.input_diff).toContain(`b/${CONFIG}`);
      expect(res.body.input_diff).toContain('+  stripeKey: "sk_live_xxx",');
      expect(res.body.input_diff).not.toContain('src/other.ts');
      expect(res.body.input_diff).not.toContain('+b');

      // Expected (AC-005): the case holds its own copy, independent of pr_files.
      await db().delete(t.prFiles).where(eq(t.prFiles.prId, f.prId));
      const read = await api('GET', `/eval-cases/${res.body.id}`);
      expect(read.status).toBe(200);
      expect(read.body.input_diff).toBe(res.body.input_diff);
    });

    it('stores the PR title and body at conversion time; a later PR edit does not reach the case (AC-006)', async () => {
      const agentId = await createAgent();
      const f = await createFinding({
        agentId,
        decision: 'accept',
        prOptions: { title: 'Original title', body: 'Original body' },
      });

      const res = await convert(f.findingId);
      expect(res.body.input_meta).toEqual({ title: 'Original title', body: 'Original body' });

      await db()
        .update(t.pullRequests)
        .set({ title: 'Renamed later', body: 'Edited later' })
        .where(eq(t.pullRequests.id, f.prId));

      // Expected (AC-006): the case keeps the old title and body.
      const read = await api('GET', `/eval-cases/${res.body.id}`);
      expect(read.body.input_meta).toEqual({ title: 'Original title', body: 'Original body' });
    });

    it('two parallel requests for one finding → one row, the same id in both answers (AC-009)', async () => {
      const agentId = await createAgent();
      const f = await createFinding({ agentId, decision: 'accept' });

      const [a, b] = await Promise.all([convert(f.findingId), convert(f.findingId)]);

      // Expected (AC-009): both succeed with the same case; exactly one row exists.
      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      expect(a.body.id).toBe(b.body.id);
      expect(await casesOfFinding(f.findingId)).toHaveLength(1);

      // A later request also returns the existing case.
      const third = await convert(f.findingId);
      expect(third.body.id).toBe(a.body.id);
    });

    it('file missing from the PR, patch null, or lines outside the diff → 409 "finding no longer matches the PR diff", no case (AC-010)', async () => {
      const agentId = await createAgent();
      const cases = [
        // finding file is not among the PR files
        await createFinding({ agentId, decision: 'accept', file: 'src/gone.ts' }),
        // file exists but has no stored patch (binary / too large)
        await createFinding({ agentId, decision: 'accept', prOptions: { files: [{ path: CONFIG, patch: null }] } }),
        // lines 500-501 are not on the new side of the diff
        await createFinding({ agentId, decision: 'dismiss', start: 500, end: 501 }),
      ];

      for (const f of cases) {
        const res = await convert(f.findingId);
        // Expected (AC-010): 409 with the stated reason.
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('conflict');
        expect(res.body.error.message).toBe(STALE_FINDING);
        expect(await casesOfFinding(f.findingId)).toHaveLength(0);
      }
    });

    it('finding without an agent, or whose agent was deleted → 409 "agent not found" (AC-011, EC-04)', async () => {
      const noAgent = await createFinding({ agentId: null, decision: 'accept' });
      const res = await convert(noAgent.findingId);
      // Expected (AC-011): 409 with the stated reason.
      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe(NO_AGENT);

      const agentId = await createAgent();
      const deleted = await createFinding({ agentId, decision: 'dismiss' });
      expect((await api('DELETE', `/agents/${agentId}`)).status).toBe(200);
      const res2 = await convert(deleted.findingId);
      expect(res2.status).toBe(409);
      expect(res2.body.error.message).toBe(NO_AGENT);
      expect(await casesOfFinding(deleted.findingId)).toHaveLength(0);
      expect(await casesOfFinding(noAgent.findingId)).toHaveLength(0);
    });

    it('finding neither accepted nor dismissed → 409 and no case (AC-012)', async () => {
      const agentId = await createAgent();
      const f = await createFinding({ agentId, decision: null });

      const res = await convert(f.findingId);

      // Expected (AC-012): 409 conflict.
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('conflict');
      expect(await casesOfFinding(f.findingId)).toHaveLength(0);
    });

    it('flipping accept → dismiss after conversion keeps the case; editing it keeps its status (EC-05, AC-008, AC-026)', async () => {
      const agentId = await createAgent();
      const f = await createFinding({ agentId, decision: 'accept' });
      const created = await convert(f.findingId);
      expect(created.body.status).toBe('active');

      const flipped = await api('POST', `/findings/${f.findingId}/dismiss`);
      expect(flipped.status).toBe(200);
      expect(flipped.body.finding.dismissed_at).not.toBeNull();

      // Expected (EC-05): the case stays as it was (active must_find), and the finding still points at it.
      expect(flipped.body.finding.eval_case_id).toBe(created.body.id);
      const again = await convert(f.findingId);
      expect(again.status).toBe(200);
      expect(again.body.id).toBe(created.body.id);
      expect(again.body.status).toBe('active');
      expect(again.body.expected_output.type).toBe('must_find');

      // Expected (AC-026): the user edits the expectation; status stays active.
      const put = await api(
        'PUT',
        `/eval-cases/${created.body.id}`,
        caseInput({ expected_output: { type: 'must_not_flag', file: CONFIG, start_line: 11, end_line: 11 } }),
      );
      expect(put.status).toBe(200);
      expect(put.body.status).toBe('active');
      expect(put.body.expected_output.type).toBe('must_not_flag');
      expect(put.body.source_finding_id).toBe(f.findingId);
    });

    it('deleting the review keeps the case and clears source_finding_id; deleting the PR does too (AC-014)', async () => {
      const agentId = await createAgent();
      const viaReview = await createFinding({ agentId, decision: 'accept' });
      const viaPr = await createFinding({ agentId, decision: 'dismiss' });
      const c1 = await convert(viaReview.findingId);
      const c2 = await convert(viaPr.findingId);

      expect((await api('DELETE', `/reviews/${viaReview.reviewId}`)).status).toBe(200);
      await db().delete(t.pullRequests).where(eq(t.pullRequests.id, viaPr.prId));

      // Expected (AC-014): both cases remain, now without a source finding, content intact.
      for (const [created, status] of [
        [c1, 'active'],
        [c2, 'draft'],
      ] as const) {
        const read = await api('GET', `/eval-cases/${created.body.id}`);
        expect(read.status).toBe(200);
        expect(read.body.source_finding_id).toBeNull();
        expect(read.body.status).toBe(status);
        expect(read.body.input_diff).toBe(created.body.input_diff);
      }
      const list = await api('GET', `/agents/${agentId}/eval-cases`);
      expect(list.body.map((c: { id: string }) => c.id).sort()).toEqual([c1.body.id, c2.body.id].sort());
    });

    it('unknown finding id and a finding of another workspace → 404; a non-uuid id → 422', async () => {
      const foreign = await createFinding({ agentId: await foreignAgent(), workspace: otherWorkspaceId, decision: null });
      await db()
        .update(t.findings)
        .set({ acceptedAt: new Date() })
        .where(eq(t.findings.id, foreign.findingId));

      // Expected: other tenants' findings are invisible.
      const res = await convert(foreign.findingId);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('not_found');
      expect((await convert('00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await convert('not-a-uuid')).status).toBe(422);
      expect(await casesOfFinding(foreign.findingId)).toHaveLength(0);
    });
  });

  // ---- hand-written cases ----------------------------------------------------

  describe('hand-written cases', () => {
    it('POST stores an active case; GET returns the diff, the list omits it (AC-025)', async () => {
      const agentId = await createAgent();

      const res = await api('POST', `/agents/${agentId}/eval-cases`, caseInput({ notes: 'from the incident' }));

      // Expected (AC-025): saved as active, content as sent, no source finding, no result yet.
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        owner_kind: 'agent',
        owner_id: agentId,
        name: 'Hardcoded Stripe key',
        status: 'active',
        source_finding_id: null,
        notes: 'from the incident',
        input_meta: { title: 'Add rate limiting', body: 'Closes #471' },
        expected_output: { type: 'must_find', file: CONFIG, start_line: 11, end_line: 11 },
        last_result: null,
      });
      expect(res.body.input_diff).toBe(fileDiff(CONFIG));

      const read = await api('GET', `/eval-cases/${res.body.id}`);
      expect(read.status).toBe(200);
      expect(read.body.input_diff).toBe(fileDiff(CONFIG));

      // Expected: the list item has no diff (a full list could be megabytes).
      const list = await api('GET', `/agents/${agentId}/eval-cases`);
      expect(list.status).toBe(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0].id).toBe(res.body.id);
      expect(list.body[0]).not.toHaveProperty('input_diff');
    });

    it('a whole_diff must_not_flag case is accepted on a readable diff (AC-025)', async () => {
      const agentId = await createAgent();
      const res = await api(
        'POST',
        `/agents/${agentId}/eval-cases`,
        caseInput({ expected_output: { type: 'must_not_flag', whole_diff: true } }),
      );
      expect(res.status).toBe(200);
      expect(res.body.expected_output).toEqual({ type: 'must_not_flag', whole_diff: true });
    });

    it('PUT replaces the content and keeps a draft a draft and an active case active (AC-026)', async () => {
      const agentId = await createAgent();
      const active = await api('POST', `/agents/${agentId}/eval-cases`, caseInput());
      const f = await createFinding({ agentId, decision: 'dismiss' });
      const draft = await convert(f.findingId);
      expect(draft.body.status).toBe('draft');

      for (const [id, status] of [
        [active.body.id, 'active'],
        [draft.body.id, 'draft'],
      ] as const) {
        const res = await api('PUT', `/eval-cases/${id}`, caseInput({ name: `Edited ${status}`, notes: 'edited' }));
        // Expected (AC-026): content replaced, status unchanged.
        expect(res.status).toBe(200);
        expect(res.body.name).toBe(`Edited ${status}`);
        expect(res.body.notes).toBe('edited');
        expect(res.body.status).toBe(status);
        expect((await api('GET', `/eval-cases/${id}`)).body.status).toBe(status);
      }
    });

    it('a diff without a readable changed file → 422 naming input_diff, on create and on update (AC-028)', async () => {
      const agentId = await createAgent();
      const existing = await api('POST', `/agents/${agentId}/eval-cases`, caseInput());
      const unreadable = [
        'this is not a diff at all',
        // only deletions: no new-side line anywhere
        'diff --git a/src/config.ts b/src/config.ts\n--- a/src/config.ts\n+++ b/src/config.ts\n@@ -1,2 +0,0 @@\n-a\n-b',
      ];

      for (const input_diff of unreadable) {
        const created = await api('POST', `/agents/${agentId}/eval-cases`, caseInput({ input_diff }));
        // Expected (AC-028): 422 with the field named.
        expect(created.status).toBe(422);
        expect(created.body.error.code).toBe('validation_error');
        expect(created.body.error.details.field).toBe('input_diff');

        const updated = await api('PUT', `/eval-cases/${existing.body.id}`, caseInput({ input_diff }));
        expect(updated.status).toBe(422);
        expect(updated.body.error.details.field).toBe('input_diff');
      }
      // Nothing was saved or changed.
      const list = await api('GET', `/agents/${agentId}/eval-cases`);
      expect(list.body).toHaveLength(1);
      expect((await api('GET', `/eval-cases/${existing.body.id}`)).body.input_diff).toBe(fileDiff(CONFIG));
    });

    it('expectation file not in the diff, start after end, or range outside the diff → 422 naming the field (AC-029)', async () => {
      const agentId = await createAgent();
      const existing = await api('POST', `/agents/${agentId}/eval-cases`, caseInput());
      const range = (file: string, start_line: number, end_line: number) => ({
        type: 'must_find',
        file,
        start_line,
        end_line,
      });
      const invalid: [string, ReturnType<typeof range>][] = [
        ['expected_output.file', range('src/missing.ts', 11, 11)],
        ['expected_output.end_line', range(CONFIG, 12, 10)],
        ['expected_output.start_line', range(CONFIG, 100, 120)],
      ];

      for (const [field, expected_output] of invalid) {
        const created = await api('POST', `/agents/${agentId}/eval-cases`, caseInput({ expected_output }));
        // Expected (AC-029): 422 naming the invalid expectation field.
        expect(created.status).toBe(422);
        expect(created.body.error.details.field).toBe(field);

        const updated = await api('PUT', `/eval-cases/${existing.body.id}`, caseInput({ expected_output }));
        expect(updated.status).toBe(422);
        expect(updated.body.error.details.field).toBe(field);
      }
      expect((await api('GET', `/agents/${agentId}/eval-cases`)).body).toHaveLength(1);

      // A range that only touches the diff (10-500 intersects 10-12) is valid.
      const touching = await api('PUT', `/eval-cases/${existing.body.id}`, caseInput({ expected_output: range(CONFIG, 12, 500) }));
      expect(touching.status).toBe(200);
    });

    it('a malformed body (missing name, unknown expectation type) → 422 and nothing saved', async () => {
      const agentId = await createAgent();
      const noName = await api('POST', `/agents/${agentId}/eval-cases`, { ...caseInput(), name: '   ' });
      const badType = await api(
        'POST',
        `/agents/${agentId}/eval-cases`,
        caseInput({ expected_output: { type: 'must_do', file: CONFIG, start_line: 1, end_line: 1 } }),
      );
      expect(noName.status).toBe(422);
      expect(badType.status).toBe(422);
      expect((await api('GET', `/agents/${agentId}/eval-cases`)).body).toEqual([]);
    });
  });

  // ---- confirm ---------------------------------------------------------------

  describe('POST /eval-cases/:id/confirm', () => {
    it('turns a draft into an active case; confirming an active case changes nothing (AC-013)', async () => {
      const agentId = await createAgent();
      const f = await createFinding({ agentId, decision: 'dismiss' });
      const draft = await convert(f.findingId);
      expect(draft.body.status).toBe('draft');

      const res = await api('POST', `/eval-cases/${draft.body.id}/confirm`);

      // Expected (AC-013): the case is active now, same content.
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('active');
      expect(res.body.id).toBe(draft.body.id);
      expect(res.body.expected_output).toEqual(draft.body.expected_output);
      expect((await api('GET', `/eval-cases/${draft.body.id}`)).body.status).toBe('active');
      expect(await activeCount(agentId)).toBe(1);

      const twice = await api('POST', `/eval-cases/${draft.body.id}/confirm`);
      expect(twice.status).toBe(200);
      expect(twice.body.status).toBe('active');
    });
  });

  // ---- stale results (AC-080) -----------------------------------------------

  describe('stale last result', () => {
    it('is stale only after the diff, PR text or expectation changed; a rename or notes edit is not (AC-080)', async () => {
      const agentId = await createAgent();
      const created = await api('POST', `/agents/${agentId}/eval-cases`, caseInput());
      const id = created.body.id as string;
      const staleInList = async () =>
        (await api('GET', `/agents/${agentId}/eval-cases`)).body.find((c: { id: string }) => c.id === id).last_result.stale;
      const staleInCase = async () => (await api('GET', `/eval-cases/${id}`)).body.last_result.stale;

      // A result exists for the saved content.
      const run = await api('POST', `/eval-cases/${id}/run`);
      expect(run.status).toBe(200);
      expect(run.body.case_id).toBe(id);
      expect(run.body.kind).toBe('single');
      // Expected: a result for unchanged content is not stale.
      expect(run.body.stale).toBe(false);
      expect(await staleInCase()).toBe(false);
      expect(await staleInList()).toBe(false);

      // Expected (AC-080): only the name and notes change → still not stale.
      const renamed = await api('PUT', `/eval-cases/${id}`, caseInput({ name: 'A new name', notes: 'a note' }));
      expect(renamed.status).toBe(200);
      expect(renamed.body.name).toBe('A new name');
      expect(renamed.body.last_result.stale).toBe(false);
      expect(await staleInCase()).toBe(false);
      expect(await staleInList()).toBe(false);

      // Expected (AC-080): the expectation changes → the result is marked stale, in the case and in the list.
      await api(
        'PUT',
        `/eval-cases/${id}`,
        caseInput({ expected_output: { type: 'must_find', file: CONFIG, start_line: 12, end_line: 12 } }),
      );
      expect(await staleInCase()).toBe(true);
      expect(await staleInList()).toBe(true);

      // Expected: the result keeps the content it was computed from, not the edited one.
      const stored = (await api('GET', `/eval-cases/${id}`)).body.last_result;
      expect(stored.expected_output).toEqual({ type: 'must_find', file: CONFIG, start_line: 11, end_line: 11 });
      expect(stored.case_name).toBe('Hardcoded Stripe key');

      // Expected: a new run for the edited content is fresh again.
      const rerun = await api('POST', `/eval-cases/${id}/run`);
      expect(rerun.status).toBe(200);
      expect(rerun.body.stale).toBe(false);
      expect(await staleInList()).toBe(false);

      // Expected: the PR text counts as content, too.
      await api('PUT', `/eval-cases/${id}`, caseInput({
        expected_output: { type: 'must_find', file: CONFIG, start_line: 12, end_line: 12 },
        input_meta: { title: 'Other title', body: 'Closes #471' },
      }));
      expect(await staleInCase()).toBe(true);
    });

    it('a case that was never run has last_result null', async () => {
      const agentId = await createAgent();
      const created = await api('POST', `/agents/${agentId}/eval-cases`, caseInput());
      const list = await api('GET', `/agents/${agentId}/eval-cases`);
      expect(list.body[0].last_result).toBeNull();
      expect(created.body.last_result).toBeNull();
    });
  });

  // ---- the 100 active cases limit (NFR-01) -------------------------------------

  describe('limit of 100 active cases per agent (NFR-01)', () => {
    it('the 101st active case is rejected on create with a message naming the limit', async () => {
      const agentId = await createAgent();
      await fillCases(agentId, 100);

      const res = await api('POST', `/agents/${agentId}/eval-cases`, caseInput());

      // Expected (NFR-01): 409 whose message names the limit; nothing saved.
      expect(res.status).toBe(409);
      expect(res.body.error.message).toContain('100');
      expect(await activeCount(agentId)).toBe(100);

      // Another agent is not affected.
      const other = await createAgent();
      expect((await api('POST', `/agents/${other}/eval-cases`, caseInput())).status).toBe(200);
    });

    it('confirming a draft and converting an accepted finding are rejected at 100; a dismissed finding (draft) is not (NFR-01)', async () => {
      const agentId = await createAgent();
      const dismissed1 = await createFinding({ agentId, decision: 'dismiss' });
      const draft = await convert(dismissed1.findingId);
      expect(draft.body.status).toBe('draft');
      await fillCases(agentId, 100);
      const accepted = await createFinding({ agentId, decision: 'accept' });
      const dismissed2 = await createFinding({ agentId, decision: 'dismiss' });

      const confirm = await api('POST', `/eval-cases/${draft.body.id}/confirm`);
      // Expected (NFR-01): confirm → 409 naming the limit; the case stays a draft.
      expect(confirm.status).toBe(409);
      expect(confirm.body.error.message).toContain('100');
      expect((await api('GET', `/eval-cases/${draft.body.id}`)).body.status).toBe('draft');

      // Expected (NFR-01): an accepted finding would be the 101st active case.
      const fromFinding = await convert(accepted.findingId);
      expect(fromFinding.status).toBe(409);
      expect(fromFinding.body.error.message).toContain('100');
      expect(await casesOfFinding(accepted.findingId)).toHaveLength(0);

      // Expected (NFR-01): a dismissed finding makes a draft, which does not count.
      const asDraft = await convert(dismissed2.findingId);
      expect(asDraft.status).toBe(200);
      expect(asDraft.body.status).toBe('draft');
      expect(await activeCount(agentId)).toBe(100);
    });

    it('drafts do not count: 99 active + 20 drafts still allows the 100th active case (NFR-01)', async () => {
      const agentId = await createAgent();
      await fillCases(agentId, 99);
      await fillCases(agentId, 20, 'draft');

      const hundredth = await api('POST', `/agents/${agentId}/eval-cases`, caseInput());
      expect(hundredth.status).toBe(200);
      expect(await activeCount(agentId)).toBe(100);
      expect((await api('POST', `/agents/${agentId}/eval-cases`, caseInput())).status).toBe(409);
    });

    it('two parallel creates at 99 active → exactly one succeeds, 100 stay (NFR-01)', async () => {
      const agentId = await createAgent();
      await fillCases(agentId, 99);

      const results = await Promise.all([
        api('POST', `/agents/${agentId}/eval-cases`, caseInput({ name: 'race a' })),
        api('POST', `/agents/${agentId}/eval-cases`, caseInput({ name: 'race b' })),
      ]);

      // Expected (NFR-01): one 200 and one 409; the agent never exceeds 100.
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await activeCount(agentId)).toBe(100);
    });
  });

  // ---- 404 scoping + DELETE ------------------------------------------------------

  describe('unknown ids and other workspaces', () => {
    const MISSING = '00000000-0000-4000-8000-000000000000';

    it('every case route answers 404 for an unknown case and for a case of another workspace', async () => {
      const foreignAgentId = await foreignAgent();
      const [foreignCase] = await db()
        .insert(t.evalCases)
        .values({
          workspaceId: otherWorkspaceId,
          ownerKind: 'agent',
          ownerId: foreignAgentId,
          name: 'foreign',
          status: 'draft',
          inputDiff: fileDiff(CONFIG),
          inputMeta: { title: null, body: null },
          expectedOutput: { type: 'must_find', file: CONFIG, start_line: 11, end_line: 11 },
          contentHash: 'foreign',
        })
        .returning();

      for (const id of [MISSING, foreignCase!.id]) {
        // Expected: the API never reveals or touches another tenant's case.
        for (const [method, url, payload] of [
          ['GET', `/eval-cases/${id}`, undefined],
          ['PUT', `/eval-cases/${id}`, caseInput()],
          ['DELETE', `/eval-cases/${id}`, undefined],
          ['POST', `/eval-cases/${id}/confirm`, undefined],
          ['POST', `/eval-cases/${id}/run`, undefined],
        ] as const) {
          const res = await api(method, url, payload);
          expect([method, url, res.status]).toEqual([method, url, 404]);
          expect(res.body.error.code).toBe('not_found');
        }
      }
      // The foreign case is untouched by the attempts above.
      const [still] = await db().select().from(t.evalCases).where(eq(t.evalCases.id, foreignCase!.id));
      expect(still).toMatchObject({ status: 'draft', name: 'foreign' });
    });

    it('listing or creating cases for an unknown agent or an agent of another workspace → 404', async () => {
      const foreignAgentId = await foreignAgent();
      for (const agentId of [MISSING, foreignAgentId]) {
        const list = await api('GET', `/agents/${agentId}/eval-cases`);
        expect(list.status).toBe(404);
        expect(list.body.error.code).toBe('not_found');
        const created = await api('POST', `/agents/${agentId}/eval-cases`, caseInput());
        expect(created.status).toBe(404);
      }
      const rows = await db().select().from(t.evalCases).where(eq(t.evalCases.ownerId, foreignAgentId));
      expect(rows).toHaveLength(0);
    });

    it('a non-uuid case id → 422', async () => {
      expect((await api('GET', '/eval-cases/nope')).status).toBe(422);
    });
  });

  describe('DELETE /eval-cases/:id', () => {
    it('removes the case but not its finding; a second delete is 404', async () => {
      const agentId = await createAgent();
      const f = await createFinding({ agentId, decision: 'accept' });
      const created = await convert(f.findingId);

      const res = await api('DELETE', `/eval-cases/${created.body.id}`);

      // Expected: { ok: true }; the case is gone from get and list, the finding is intact and convertible again.
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      expect((await api('GET', `/eval-cases/${created.body.id}`)).status).toBe(404);
      expect((await api('GET', `/agents/${agentId}/eval-cases`)).body).toEqual([]);
      expect((await api('DELETE', `/eval-cases/${created.body.id}`)).status).toBe(404);
      const reviews = await api('GET', `/pulls/${f.prId}/reviews`);
      expect(reviews.body[0].findings[0].eval_case_id).toBeNull();
      const again = await convert(f.findingId);
      expect(again.status).toBe(200);
      expect(again.body.id).not.toBe(created.body.id);
    });

    it('deleting an agent deletes its cases but not the cases of other agents', async () => {
      const doomed = await createAgent();
      const kept = await createAgent();
      await api('POST', `/agents/${doomed}/eval-cases`, caseInput());
      await api('POST', `/agents/${doomed}/eval-cases`, caseInput({ name: 'second' }));
      const keptCase = await api('POST', `/agents/${kept}/eval-cases`, caseInput());

      expect((await api('DELETE', `/agents/${doomed}`)).status).toBe(200);

      // Expected: eval_cases has no FK to its owner, so the agent delete must remove them.
      const left = await db().select().from(t.evalCases).where(eq(t.evalCases.ownerId, doomed));
      expect(left).toHaveLength(0);
      expect((await api('GET', `/eval-cases/${keptCase.body.id}`)).status).toBe(200);
    });
  });
});
