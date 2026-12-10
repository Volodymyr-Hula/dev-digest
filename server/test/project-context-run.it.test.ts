import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { rm } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import type { ChatMessage, Review, RunTrace } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { TempCloneGit, insertRepo, makeCloneRoot } from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const ONE_FILE_DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

const TWO_FILE_DIFF = `${ONE_FILE_DIFF}
diff --git a/src/db.ts b/src/db.ts
--- a/src/db.ts
+++ b/src/db.ts
@@ -1,2 +1,3 @@
 import x from 'x';
+import y from 'y';
 export {};`;

const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 95, findings: [] };

const ARCH = '# Architecture\nModule api/ never imports db/ directly.\n';
const SPEC_B = '# Spec B\nEvery route validates its body.\n';
const LESSON = '# Lesson\nNever log secrets.\n';
// far over the 8000-token per-document budget under any tokenizer (>= 1 token per word)
const BIG = `# Big doc\n${Array.from({ length: 30_000 }, (_, i) => `w${i}`).join(' ')}\n`;

const DOCS: Record<string, string> = {
  'docs/arch.md': ARCH,
  'specs/b.md': SPEC_B,
  'insights/lesson.md': LESSON,
  'specs/big.md': BIG,
};

type Overrides = NonNullable<Parameters<typeof buildApp>[0]['overrides']>;

d('project context in review runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let cloneRoot: string;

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

  async function makeApp(diff: string, extra: Overrides = {}) {
    const llm = new MockLLMProvider('openai', { structured: REVIEW });
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new TempCloneGit(cloneRoot, { diff }),
        github: new MockGitHubClient({ pulls: [] }),
        llm: { openai: llm },
        ...extra,
      },
    });
    return { app, llm };
  }

  async function setupPr(files: Record<string, string> | undefined, patchedFiles = ['src/config.ts']) {
    const db = pg.handle.db;
    const repo = await insertRepo(db, workspaceId, cloneRoot, files);
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo.id,
        number: 482,
        title: 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'a1b2c3d4',
        additions: 1,
        deletions: 0,
        filesCount: patchedFiles.length,
        status: 'needs_review',
      })
      .returning();
    await db.insert(t.prFiles).values(
      patchedFiles.map((path) => ({ prId: pr!.id, path, additions: 1, deletions: 0, patch: '@@ -1,1 +1,2 @@\n a\n+b' })),
    );
    return pr!;
  }

  type App = Awaited<ReturnType<typeof buildApp>>;

  async function mkAgent(app: App, name: string, extra: Record<string, unknown> = {}) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.', ...extra },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string };
  }
  async function mkSkill(app: App, name: string, paths: string[], extra: Record<string, unknown> = {}) {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name, type: 'custom', body: `Rule of ${name}`, ...extra },
    });
    expect(res.statusCode).toBe(201);
    const skill = res.json() as { id: string };
    const put = await app.inject({ method: 'PUT', url: `/skills/${skill.id}/context`, payload: { paths } });
    expect(put.statusCode).toBe(200);
    return skill;
  }
  const attach = (app: App, agentId: string, paths: string[]) =>
    app.inject({ method: 'PUT', url: `/agents/${agentId}/context`, payload: { paths } });

  /** Run one agent on the PR and return its persisted trace once the run is terminal. */
  async function runAndTrace(app: App, prId: string, agentId: string) {
    const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: { agentId } });
    expect(res.statusCode).toBe(200);
    const runId = res.json().runs[0].run_id as string;
    await waitForPrRuns(pg.handle.db, prId, { expected: 1 });
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json() as RunTrace;
    return { runId, run: run!, trace };
  }

  const userMessage = (messages: ChatMessage[]) => messages.find((m) => m.role === 'user')!.content;
  const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');

  it('injects an attached doc as an untrusted `project-doc-1` block under `## Project context` (AC-090)', async () => {
    const { app, llm } = await makeApp(ONE_FILE_DIFF);
    const pr = await setupPr(DOCS);
    const agent = await mkAgent(app, 'ctx-basic');
    await attach(app, agent.id, ['docs/arch.md']);

    const { run, trace } = await runAndTrace(app, pr.id, agent.id);
    expect(run.status).toBe('done');

    const calls = structuredCalls(llm);
    expect(calls).toHaveLength(1);
    const user = userMessage((calls[0]!.req as { messages: ChatMessage[] }).messages);
    expect(user).toContain('## Project context');
    const block = /<untrusted source="project-doc-1">\n([\s\S]*?)\n<\/untrusted>/.exec(user);
    expect(block, 'project-doc-1 block').not.toBeNull();
    expect(block![1]!.startsWith('path: docs/arch.md\n')).toBe(true);
    expect(block![1]).toContain('Module api/ never imports db/ directly.');
    // the section sits before the diff, and the trace records the same block
    expect(user.indexOf('## Project context')).toBeLessThan(user.indexOf('## Diff to review'));
    expect(trace.prompt_assembly.specs).toContain('path: docs/arch.md');
    expect(trace.prompt_assembly.user).toContain('## Project context');
    // the system message's guard names project documents as data
    const system = (calls[0]!.req as { messages: ChatMessage[] }).messages.find((m) => m.role === 'system')!;
    expect(system.content).toContain('attached project documents');

    await app.close();
  });

  it('makes no LLM call beyond the review chunks: one call single-pass, one per file in map-reduce (AC-072)', async () => {
    const single = await makeApp(ONE_FILE_DIFF);
    const pr1 = await setupPr(DOCS);
    const a1 = await mkAgent(single.app, 'ctx-single');
    await attach(single.app, a1.id, ['docs/arch.md', 'specs/b.md']);
    const r1 = await runAndTrace(single.app, pr1.id, a1.id);
    expect(single.llm.calls).toHaveLength(r1.trace.tool_calls.length);
    expect(single.llm.calls.map((c) => c.method)).toEqual(['completeStructured']);
    await single.app.close();

    const multi = await makeApp(TWO_FILE_DIFF);
    const pr2 = await setupPr(DOCS, ['src/config.ts', 'src/db.ts']);
    const a2 = await mkAgent(multi.app, 'ctx-map', { strategy: 'map-reduce' });
    await attach(multi.app, a2.id, ['docs/arch.md']);
    const r2 = await runAndTrace(multi.app, pr2.id, a2.id);
    expect(r2.trace.tool_calls).toHaveLength(2);
    expect(multi.llm.calls.map((c) => c.method)).toEqual(['completeStructured', 'completeStructured']);
    // the section repeats in every per-file prompt (EC-06)
    for (const call of multi.llm.calls) {
      const user = userMessage((call.req as { messages: ChatMessage[] }).messages);
      expect(user).toContain('<untrusted source="project-doc-1">\npath: docs/arch.md\n');
    }
    await multi.app.close();
  });

  it('records specs_read, project_context sources, project_context_tokens and one log line for the injected docs (AC-080..082, AC-087, EC-02)', async () => {
    const { app, llm } = await makeApp(ONE_FILE_DIFF);
    const pr = await setupPr(DOCS);
    const agent = await mkAgent(app, 'ctx-trace');
    const skill = await mkSkill(app, 'alpha-ctx-skill', ['docs/arch.md', 'insights/lesson.md', 'docs/gone.md']);
    const link = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [skill.id] },
    });
    expect(link.statusCode).toBe(200);
    // arch.md is attached by the agent AND the skill; big.md exceeds the per-doc budget
    await attach(app, agent.id, ['specs/b.md', 'docs/arch.md', 'specs/big.md']);

    const { run, trace } = await runAndTrace(app, pr.id, agent.id);
    expect(run.status).toBe('done');
    const tokenizer = app.container.tokenizer;

    // one entry per requested path, deduplicated, agent paths first then skill paths
    const entries = trace.project_context!;
    expect(entries.map((e) => [e.path, e.status])).toEqual([
      ['specs/b.md', 'included'],
      ['docs/arch.md', 'included'],
      ['specs/big.md', 'truncated'],
      ['insights/lesson.md', 'included'],
      ['docs/gone.md', 'missing'],
    ]);
    const bySource = Object.fromEntries(entries.map((e) => [e.path, e.sources]));
    expect(bySource['specs/b.md']).toEqual([{ kind: 'agent' }]);
    expect(bySource['docs/arch.md']).toEqual([{ kind: 'agent' }, { kind: 'skill', id: skill.id, name: 'alpha-ctx-skill' }]);
    expect(bySource['insights/lesson.md']).toEqual([{ kind: 'skill', id: skill.id, name: 'alpha-ctx-skill' }]);
    expect(bySource['docs/gone.md']).toEqual([{ kind: 'skill', id: skill.id, name: 'alpha-ctx-skill' }]);

    // estimated tokens: whole-file estimate for included docs, 0 for the missing one
    const tokensOf = (path: string) => entries.find((e) => e.path === path)!.tokens;
    expect(tokensOf('specs/b.md')).toBe(tokenizer.count(SPEC_B));
    expect(tokensOf('docs/arch.md')).toBe(tokenizer.count(ARCH));
    expect(tokensOf('insights/lesson.md')).toBe(tokenizer.count(LESSON));
    expect(tokensOf('docs/gone.md')).toBe(0);
    // truncated: cut at the 8000-token budget (+ marker line), far below the full text
    expect(tokensOf('specs/big.md')).toBeGreaterThan(7_000);
    expect(tokensOf('specs/big.md')).toBeLessThan(8_100);

    // AC-082: the sum of every entry's tokens
    const sum = entries.reduce((n, e) => n + e.tokens, 0);
    expect(trace.project_context_tokens).toBe(sum);

    // AC-080: injected paths only (included + truncated), in prompt order
    expect(trace.specs_read).toEqual(['specs/b.md', 'docs/arch.md', 'specs/big.md', 'insights/lesson.md']);

    // prompt order matches: project-doc-N labels follow specs_read
    const user = userMessage((structuredCalls(llm)[0]!.req as { messages: ChatMessage[] }).messages);
    const labelled = [...user.matchAll(/<untrusted source="project-doc-(\d+)">\npath: ([^\n]+)\n/g)].map((m) => [
      Number(m[1]),
      m[2],
    ]);
    expect(labelled).toEqual(trace.specs_read.map((p, i) => [i + 1, p]));
    expect(user.match(/path: docs\/arch\.md/g)).toHaveLength(1); // injected once (EC-02)
    expect(user).toMatch(/\[truncated: 8000 of \d+ tokens\]/);
    expect(user).not.toContain('docs/gone.md');

    // AC-087: exactly one live-log line, naming the injected docs and the tokens
    const lines = trace.log.filter((l) => l.msg.startsWith('Project context'));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.msg).toBe(`Project context: 4 doc(s), ≈${sum} tokens`);

    await app.close();
  });

  it('runs on with no section when every attached doc is missing, recording each as `missing` (EC-03, AC-070)', async () => {
    const { app, llm } = await makeApp(ONE_FILE_DIFF);
    const pr = await setupPr(DOCS);
    const agent = await mkAgent(app, 'ctx-missing');
    await attach(app, agent.id, ['docs/nope.md', 'specs/also-nope.md']);

    const { run, trace } = await runAndTrace(app, pr.id, agent.id);

    expect(run.status).toBe('done');
    expect(trace.project_context!.map((e) => [e.path, e.status, e.tokens])).toEqual([
      ['docs/nope.md', 'missing', 0],
      ['specs/also-nope.md', 'missing', 0],
    ]);
    expect(trace.project_context!.every((e) => e.sources.length === 1 && e.sources[0]!.kind === 'agent')).toBe(true);
    expect(trace.specs_read).toEqual([]);
    expect(trace.project_context_tokens).toBe(0);
    expect(trace.prompt_assembly.specs).toBeNull();
    expect(trace.prompt_assembly.user).not.toContain('## Project context');
    const user = userMessage((structuredCalls(llm)[0]!.req as { messages: ChatMessage[] }).messages);
    expect(user).not.toContain('## Project context');
    expect(user).not.toContain('project-doc-');

    await app.close();
  });

  it('records `unreadable` / not_cloned for attached docs of a repo without a clone and still finishes the run (EC-09, NFR-07)', async () => {
    const { app, llm } = await makeApp(ONE_FILE_DIFF);
    const pr = await setupPr(undefined); // clone_path null
    const agent = await mkAgent(app, 'ctx-notcloned');
    await attach(app, agent.id, ['docs/arch.md']);

    const { run, trace } = await runAndTrace(app, pr.id, agent.id);

    expect(run.status).toBe('done');
    expect(trace.project_context).toEqual([
      { path: 'docs/arch.md', sources: [{ kind: 'agent' }], tokens: 0, status: 'unreadable', reason: 'not_cloned' },
    ]);
    expect(trace.specs_read).toEqual([]);
    expect(userMessage((structuredCalls(llm)[0]!.req as { messages: ChatMessage[] }).messages)).not.toContain(
      '## Project context',
    );

    await app.close();
  });

  it('revalidates stored paths at run time: a tampered row becomes `unreadable` / invalid_path and is never read (AC-062, EC-08)', async () => {
    const { app, llm } = await makeApp(ONE_FILE_DIFF);
    const pr = await setupPr(DOCS);
    const agent = await mkAgent(app, 'ctx-tampered');
    // bypass the PUT validation: write rows straight into the link table
    await pg.handle.db.insert(t.agentContextDocs).values([
      { agentId: agent.id, position: 0, path: '../outside.md' },
      { agentId: agent.id, position: 1, path: 'docs/arch.md' },
      { agentId: agent.id, position: 2, path: 'src/config.ts' },
    ]);

    const { run, trace } = await runAndTrace(app, pr.id, agent.id);

    expect(run.status).toBe('done');
    expect(trace.project_context!.map((e) => [e.path, e.status, e.reason ?? null, e.tokens])).toEqual([
      ['../outside.md', 'unreadable', 'invalid_path', 0],
      ['docs/arch.md', 'included', null, app.container.tokenizer.count(ARCH)],
      ['src/config.ts', 'unreadable', 'invalid_path', 0],
    ]);
    expect(trace.specs_read).toEqual(['docs/arch.md']);
    const user = userMessage((structuredCalls(llm)[0]!.req as { messages: ChatMessage[] }).messages);
    expect(user).not.toContain('path: ../outside.md');
    expect(user).not.toContain('path: src/config.ts');

    await app.close();
  });

  it('takes inherited docs only from enabled skills, in the same skill order as `agentsRepo.linkedSkills` (EC-14, AC-060)', async () => {
    const { app, llm } = await makeApp(ONE_FILE_DIFF);
    const pr = await setupPr(DOCS);
    const agent = await mkAgent(app, 'ctx-skill-order');
    // byte order puts 'ord-a-z' before 'ord-ab'; a locale compare that skips '-' flips them —
    // whatever the DB collation, the run must follow the order the prompt's skills use
    const zulu = await mkSkill(app, 'ord-a-z', ['specs/b.md']);
    const alpha = await mkSkill(app, 'ord-ab', ['docs/arch.md']);
    const off = await mkSkill(app, 'ord-off', ['insights/lesson.md'], { enabled: false });
    const link = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [alpha.id, zulu.id, off.id] },
    });
    expect(link.statusCode).toBe(200);

    const { run, trace } = await runAndTrace(app, pr.id, agent.id);

    expect(run.status).toBe('done');
    const entries = trace.project_context!;
    expect(entries.map((e) => e.path)).not.toContain('insights/lesson.md');
    const skillOrder = entries.map((e) => (e.sources[0]!.kind === 'skill' ? e.sources[0]!.id : null));
    const linked = (await app.container.agentsRepo.linkedSkills(agent.id))
      .filter((l) => l.skill.enabled)
      .map((l) => l.skill.id);
    expect(skillOrder).toEqual(linked);
    const user = userMessage((structuredCalls(llm)[0]!.req as { messages: ChatMessage[] }).messages);
    expect(user).not.toContain('Never log secrets.');

    await app.close();
  });

  it('still completes the run, without the section, when the project-context resolver throws (NFR-07)', async () => {
    const { app, llm } = await makeApp(ONE_FILE_DIFF, {
      projectContext: {
        assembleForRun: async () => {
          throw new Error('resolver exploded');
        },
      },
    });
    const pr = await setupPr(DOCS);
    const agent = await mkAgent(app, 'ctx-throws');
    // attached through the real service routes; only the run-time resolver is replaced
    const saved = await attach(app, agent.id, ['docs/arch.md']);
    expect(saved.statusCode).toBe(200);

    const { run, trace } = await runAndTrace(app, pr.id, agent.id);

    expect(run.status).toBe('done');
    expect(run.error ?? null).toBeNull();
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(userMessage((structuredCalls(llm)[0]!.req as { messages: ChatMessage[] }).messages)).not.toContain(
      '## Project context',
    );
    expect(trace.prompt_assembly.specs).toBeNull();
    expect(trace.specs_read).toEqual([]);
    expect(trace.project_context ?? []).toEqual([]);
    expect(trace.project_context_tokens ?? 0).toBe(0);
    expect(trace.log.some((l) => l.msg.includes('resolver exploded'))).toBe(true);

    await app.close();
  });
});
