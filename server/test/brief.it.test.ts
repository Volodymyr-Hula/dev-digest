import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { rm } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import type { ChatMessage, PrBrief, PrBriefGenerated, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { PrBrief as PrBriefSchema } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { TempCloneGit, insertRepo, makeCloneRoot } from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitHubClient } from '../src/adapters/mocks.js';
import { ExternalServiceError } from '../src/platform/errors.js';
import * as t from '../src/db/schema.js';

/**
 * PR Brief end to end on real Postgres (spec: specs/pr-brief.md AC-018, AC-019,
 * AC-040..AC-044, AC-047, AC-055, AC-057, AC-061, AC-064, AC-066, NFR-06, EC-14;
 * contracts C-03..C-06).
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

const HEAD = 'a1b2c3d4';
const MISSING = '00000000-0000-4000-8000-000000000000';

const GENERATED: PrBriefGenerated = {
  summary: 'Adds a rate limiter and its config.',
  risks: [
    {
      kind: 'security',
      title: 'Credential in config',
      explanation: 'A literal key is added.',
      severity: 'high',
      file_refs: ['./src/config.ts:12', 'ghost.ts:1'],
    },
    { kind: 'api', title: 'Only invented refs', explanation: 'x', severity: 'low', file_refs: ['nowhere.ts'] },
  ],
  review_focus: [
    { file: 'src/config.ts', line: 12, reason: 'new credential-like value' },
    { file: 'invented.ts', line: 3, reason: 'not part of the PR' },
  ],
};

const CLASSIFICATION = {
  intent_class: 'feature',
  summary: 'Add rate limiting to the public API.',
  rationale: 'Title and description say so.',
  in_scope: ['limiter'],
  out_of_scope: ['billing'],
};

const newLlm = () =>
  new MockLLMProvider('openai', {
    structuredBySchema: { PrBriefGenerated: GENERATED, IntentClassification: CLASSIFICATION },
  });
const briefCalls = (llm: MockLLMProvider) =>
  llm.calls.filter(
    (c) => c.method === 'completeStructured' && (c.req as StructuredRequest<unknown>).schemaName === 'PrBriefGenerated',
  );

/** A model whose brief request fails the way an adapter does after its reprompts. */
class InvalidOutputLLM extends MockLLMProvider {
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    throw new ExternalServiceError('Model output failed validation after 1 retry');
  }
}

type Overrides = NonNullable<Parameters<typeof buildApp>[0]['overrides']>;

d('PR brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let cloneRoot: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    cloneRoot = await makeCloneRoot();
  });
  afterAll(async () => {
    await pg?.stop();
    if (cloneRoot) await rm(cloneRoot, { recursive: true, force: true });
  });

  const db = () => pg.handle.db;

  /** A PR with a description and two changed files (`src/config.ts`, `src/limiter.ts`). */
  async function setupPr(over: { body?: string | null; workspace?: string; cloneFiles?: Record<string, string> } = {}) {
    const ws = over.workspace ?? workspaceId;
    const repo = over.cloneFiles
      ? await insertRepo(db(), ws, cloneRoot, over.cloneFiles)
      : (
          await db()
            .insert(t.repos)
            .values({ workspaceId: ws, owner: 'acme', name: `brief-api-${seq}`, fullName: `acme/brief-api-${seq++}` })
            .returning()
        )[0]!;
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo.id,
        number: 482,
        title: 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: HEAD,
        additions: 5,
        deletions: 0,
        filesCount: 2,
        status: 'needs_review',
        body: over.body === undefined ? 'Add rate limiting to the public API.' : over.body,
      })
      .returning();
    await db()
      .insert(t.prFiles)
      .values([
        { prId: pr!.id, path: 'src/config.ts', additions: 1, deletions: 0, patch: '@@ -10,3 +10,4 @@\n+  stripeKey: "sk_live_xxx",' },
        { prId: pr!.id, path: 'src/limiter.ts', additions: 4, deletions: 0, patch: '@@ -0,0 +1,4 @@\n+export const limit = 1;' },
      ]);
    return { repo, pr: pr! };
  }

  function appWith(llm: MockLLMProvider = newLlm(), extra: Overrides = {}) {
    return buildApp({
      config: config(),
      db: db(),
      overrides: {
        embedder: new MockEmbedder(),
        git: new TempCloneGit(cloneRoot, { diff: DIFF }),
        github: new MockGitHubClient({ pulls: [] }),
        // `risk_brief` defaults to openai, `review_intent` to openrouter
        llm: { openai: llm, openrouter: llm },
        ...extra,
      },
    });
  }
  type App = Awaited<ReturnType<typeof appWith>>;

  const brief = (app: App, prId: string) => app.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
  const generate = (app: App, prId: string) => app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
  const briefRuns = (prId: string) =>
    db()
      .select()
      .from(t.agentRuns)
      .where(and(eq(t.agentRuns.prId, prId), eq(t.agentRuns.kind, 'brief')));
  const storedBrief = async (prId: string) =>
    (await db().select().from(t.prBrief).where(eq(t.prBrief.prId, prId)))[0]?.json as PrBrief | undefined;

  it('risk_brief defaults to openai / gpt-4.1 (the model the brief is generated with)', async () => {
    const app = await appWith();
    expect(await app.container.resolveFeatureModel(workspaceId, 'risk_brief')).toEqual({
      provider: 'openai',
      model: 'gpt-4.1',
    });
    await app.close();
  });

  it('seed: PR #482 ships a brief that parses as PrBrief, is current (not stale) and has no blast; reading it calls no model (AC-040, AC-041)', async () => {
    const llm = newLlm();
    const app = await appWith(llm);
    const [seeded] = await db().select().from(t.pullRequests).where(eq(t.pullRequests.number, 482));
    const res = await brief(app, seeded!.id);
    expect(res.statusCode).toBe(200);
    const body = res.json() as { brief: PrBrief; stale: boolean };
    expect(PrBriefSchema.safeParse(body.brief).success).toBe(true);
    expect(body.stale).toBe(false);
    expect(body.brief.head_sha).toBe(seeded!.headSha);
    expect(body.brief.blast).toBeNull();
    expect(body.brief.risks.risks.length).toBeGreaterThan(0);
    expect(body.brief.review_focus.length).toBeGreaterThan(0);
    expect(llm.calls).toHaveLength(0);
    await app.close();
  });

  it('GET and POST answer 404 for an unknown PR and for a PR of another workspace; a malformed id is 422 (AC-019)', async () => {
    const llm = newLlm();
    const app = await appWith(llm);
    const [other] = await db().insert(t.workspaces).values({ name: 'someone else' }).returning();
    const { pr: foreign } = await setupPr({ workspace: other!.id });

    for (const id of [MISSING, foreign.id]) {
      const g = await brief(app, id);
      expect(g.statusCode).toBe(404);
      expect(g.json().error.code).toBe('not_found');
      const p = await generate(app, id);
      expect(p.statusCode).toBe(404);
      expect(p.json().error.code).toBe('not_found');
    }
    expect((await brief(app, 'not-a-uuid')).statusCode).toBe(422);
    expect(llm.calls).toHaveLength(0);
    expect(await briefRuns(foreign.id)).toHaveLength(0);
    expect(await storedBrief(foreign.id)).toBeUndefined();
    await app.close();
  });

  it('GET before any generation is { brief: null, stale: false } and never calls a model (C-03, AC-041)', async () => {
    const llm = newLlm();
    const app = await appWith(llm);
    const { pr } = await setupPr();
    const res = await brief(app, pr.id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ brief: null, stale: false });
    expect(llm.calls).toHaveLength(0);
    await app.close();
  });

  it('POST generates one brief: stored with the PR head sha, one brief agent run with attempts/tokens/cost; GET then serves it without a model call (AC-041, AC-042, AC-050, AC-058..AC-061, C-04, C-05, C-06)', async () => {
    const llm = newLlm();
    const app = await appWith(llm);
    const { pr } = await setupPr();

    const res = await generate(app, pr.id);
    expect(res.statusCode).toBe(200);
    const body = res.json() as { brief: PrBrief; stale: boolean };
    expect(body.stale).toBe(false);
    expect(PrBriefSchema.safeParse(body.brief).success).toBe(true);
    expect(body.brief).toMatchObject({
      head_sha: HEAD,
      model: 'gpt-4.1',
      provider: 'openai',
      tokens_in: 100,
      tokens_out: 50,
      cost_usd: 0.001,
      history: null,
      summary: GENERATED.summary,
    });
    // exactly one structured request, on the brief schema
    expect(llm.calls).toHaveLength(1);
    expect(briefCalls(llm)).toHaveLength(1);
    // the model never sees hunk bodies, only paths and counts
    const prompt = (briefCalls(llm)[0]!.req as { messages: ChatMessage[] }).messages.map((m) => m.content).join('\n');
    expect(prompt).toContain('src/config.ts [core] +1 -0');
    expect(prompt).not.toContain('sk_live_xxx');
    expect(prompt).not.toContain('@@ -10,3');
    // invented refs removed: kept ref normalised, the invented-only risk dropped
    expect(body.brief.risks.risks.map((r) => r.title)).toEqual(['Credential in config']);
    expect(body.brief.risks.risks[0]!.file_refs).toEqual(['src/config.ts:12']);
    expect(body.brief.review_focus).toEqual([{ file: 'src/config.ts', line: 12, reason: 'new credential-like value' }]);
    expect(body.brief.dropped_refs).toBe(3);
    // no intent derived, no clone docs
    expect(body.brief.missing_inputs).toEqual(expect.arrayContaining(['intent', 'specs']));
    expect(body.brief.missing_inputs).not.toContain('description');
    expect(body.brief.intent).toBeNull();

    // AC-042: the stored json carries the PR's head sha
    const stored = await storedBrief(pr.id);
    expect(stored).toEqual(body.brief);
    expect(stored!.head_sha).toBe(HEAD);

    // AC-061: one agent run of kind brief
    const runs = await briefRuns(pr.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      kind: 'brief',
      agentId: null,
      status: 'done',
      provider: 'openai',
      model: 'gpt-4.1',
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      attempts: 1,
      findingsCount: 0,
      error: null,
    });
    expect(runs[0]!.durationMs).toBeGreaterThanOrEqual(0);

    // AC-041 / AC-040: a later read is the stored copy, no new call
    const read = await brief(app, pr.id);
    expect(read.statusCode).toBe(200);
    expect(read.json()).toEqual({ brief: body.brief, stale: false });
    expect(llm.calls).toHaveLength(1);
    await app.close();
  });

  it('a new head sha makes the stored brief stale; a refresh replaces it and clears stale (AC-044, AC-046)', async () => {
    const llm = newLlm();
    const app = await appWith(llm);
    const { pr } = await setupPr();
    const first = (await generate(app, pr.id)).json() as { brief: PrBrief };

    await db().update(t.pullRequests).set({ headSha: 'ffff0000' }).where(eq(t.pullRequests.id, pr.id));
    const stale = (await brief(app, pr.id)).json() as { brief: PrBrief; stale: boolean };
    expect(stale.stale).toBe(true);
    expect(stale.brief).toEqual(first.brief); // still the old brief, only flagged
    expect(llm.calls).toHaveLength(1);

    const refreshed = (await generate(app, pr.id)).json() as { brief: PrBrief; stale: boolean };
    expect(refreshed.stale).toBe(false);
    expect(refreshed.brief.head_sha).toBe('ffff0000');
    expect((await storedBrief(pr.id))!.head_sha).toBe('ffff0000');
    const after = (await brief(app, pr.id)).json() as { stale: boolean };
    expect(after.stale).toBe(false);
    // one row per PR, two runs
    expect(await db().select().from(t.prBrief).where(eq(t.prBrief.prId, pr.id))).toHaveLength(1);
    expect(await briefRuns(pr.id)).toHaveLength(2);
    await app.close();
  });

  it('a failing model answers 502, leaves the stored brief unchanged and records a failed brief run with the error (AC-018, AC-057, AC-066)', async () => {
    const good = await appWith(newLlm());
    const { pr } = await setupPr();
    const first = (await generate(good, pr.id)).json() as { brief: PrBrief };
    await good.close();

    const failing = new InvalidOutputLLM('openai');
    const app = await appWith(failing);
    const res = await generate(app, pr.id);
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('external_service_error');

    // the first brief is untouched, on the API and in the table
    const read = (await brief(app, pr.id)).json() as { brief: PrBrief; stale: boolean };
    expect(read.brief).toEqual(first.brief);
    expect(read.stale).toBe(false);
    expect(await storedBrief(pr.id)).toEqual(first.brief);

    const runs = await briefRuns(pr.id);
    expect(runs).toHaveLength(2);
    const failed = runs.find((r) => r.status === 'failed')!;
    expect(failed.error).toContain('Model output failed validation');
    expect(failed.kind).toBe('brief');

    // a PR that never had a brief stays without one after a failed generation
    const { pr: fresh } = await setupPr();
    expect((await generate(app, fresh.id)).statusCode).toBe(502);
    expect((await brief(app, fresh.id)).json()).toEqual({ brief: null, stale: false });
    expect(await storedBrief(fresh.id)).toBeUndefined();
    await app.close();
  });

  it('a missing provider key answers the 500 config_error envelope naming the provider and leaves no run row and no brief (AC-064, EC-17)', async () => {
    const llm = newLlm();
    // `openai` (the risk_brief default) is not injected, and NODE_ENV=test never builds a real adapter
    const app = await appWith(llm, { llm: { openrouter: llm } });
    const { pr } = await setupPr();

    const res = await generate(app, pr.id);
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('config_error');
    expect(res.json().error.message).toMatch(/openai/i);
    expect(llm.calls).toHaveLength(0);
    expect(await briefRuns(pr.id)).toHaveLength(0);
    expect(await storedBrief(pr.id)).toBeUndefined();
    await app.close();
  });

  it('the risk_brief choice in Settings picks the model of the request and of the stored brief (AC-051)', async () => {
    const llm = newLlm();
    const app = await appWith(llm);
    const { pr } = await setupPr();
    const put = await app.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { risk_brief: { provider: 'openrouter', model: 'z-ai/glm-4.7-flash' } } },
    });
    expect(put.statusCode).toBe(200);

    const res = await generate(app, pr.id);
    expect(res.json().brief).toMatchObject({ provider: 'openrouter', model: 'z-ai/glm-4.7-flash' });
    expect((briefCalls(llm)[0]!.req as StructuredRequest<unknown>).model).toBe('z-ai/glm-4.7-flash');
    expect((await briefRuns(pr.id))[0]).toMatchObject({ provider: 'openrouter', model: 'z-ai/glm-4.7-flash' });

    await app.inject({ method: 'PUT', url: '/settings', payload: { feature_models: {} } });
    await app.close();
  });

  it('a brief run is handled like an intent run: kept out of the PR run history and active runs, counted in the PR-list cost (NFR-06); the derived intent feeds the brief (C-07)', async () => {
    const llm = newLlm();
    const app = await appWith(llm);
    const { repo, pr } = await setupPr();

    expect((await app.inject({ method: 'POST', url: `/pulls/${pr.id}/intent/derive` })).statusCode).toBe(200);
    const res = await generate(app, pr.id);
    expect(res.statusCode).toBe(200);
    const body = res.json() as { brief: PrBrief };
    expect(body.brief.intent).toEqual({
      intent: CLASSIFICATION.summary,
      in_scope: ['limiter'],
      out_of_scope: ['billing'],
    });
    expect(body.brief.missing_inputs).not.toContain('intent');

    const kinds = (await db().select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id))).map((r) => r.kind).sort();
    expect(kinds).toEqual(['brief', 'intent']);

    // neither shows in the review run history nor as an active run
    expect((await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json()).toEqual([]);
    const active = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs/active` })).json();
    expect(Array.isArray(active) ? active : (active.runs ?? [])).toHaveLength(0);

    // both are counted in the PR-list cost (0.001 each)
    const list = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).json() as {
      id: string;
      cost_usd: number | null;
    }[];
    expect(list.find((p) => p.id === pr.id)!.cost_usd).toBeCloseTo(0.002, 10);
    await app.close();
  });

  it('deleting the PR removes its brief row through the FK cascade (EC-14, C-05)', async () => {
    const app = await appWith();
    const { pr } = await setupPr();
    expect((await generate(app, pr.id)).statusCode).toBe(200);
    expect(await storedBrief(pr.id)).toBeDefined();

    await db().delete(t.pullRequests).where(eq(t.pullRequests.id, pr.id));
    expect(await db().select().from(t.prBrief).where(eq(t.prBrief.prId, pr.id))).toHaveLength(0);
    expect((await brief(app, pr.id)).statusCode).toBe(404);
    await app.close();
  });

  it('attached specs are the union of the enabled agents\' docs ordered by agent name, whatever the creation order (AC-055)', async () => {
    const llm = newLlm();
    const app = await appWith(llm);
    const { pr } = await setupPr({
      cloneFiles: {
        'specs/alpha.md': '# Alpha spec\nALPHA_SPEC_MARKER\n',
        'specs/beta.md': '# Beta spec\nBETA_SPEC_MARKER\n',
        'specs/shared.md': '# Shared spec\nSHARED_SPEC_MARKER\n',
      },
    });
    const mk = async (name: string, paths: string[]) => {
      const created = await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.' },
      });
      expect(created.statusCode).toBe(201);
      const id = (created.json() as { id: string }).id;
      expect((await app.inject({ method: 'PUT', url: `/agents/${id}/context`, payload: { paths } })).statusCode).toBe(200);
      return id;
    };
    // created in the reverse of name order
    await mk('Brief-Beta', ['specs/shared.md', 'specs/beta.md']);
    await mk('Brief-Alpha', ['specs/alpha.md', 'specs/shared.md']);

    const res = await generate(app, pr.id);
    expect(res.statusCode).toBe(200);
    expect(res.json().brief.missing_inputs).not.toContain('specs');

    const user = (briefCalls(llm)[0]!.req as { messages: ChatMessage[] }).messages.find((m) => m.role === 'user')!.content;
    const at = (s: string) => user.indexOf(s);
    expect(at('ALPHA_SPEC_MARKER')).toBeGreaterThan(-1);
    expect(at('BETA_SPEC_MARKER')).toBeGreaterThan(-1);
    expect(at('ALPHA_SPEC_MARKER')).toBeLessThan(at('BETA_SPEC_MARKER'));
    // a doc attached to both agents is sent once
    expect(user.split('SHARED_SPEC_MARKER')).toHaveLength(2);
    await app.close();
  });
});
