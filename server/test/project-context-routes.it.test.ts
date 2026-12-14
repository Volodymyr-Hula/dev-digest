import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { TempCloneGit, insertRepo, makeCloneRoot, writeClone } from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const ARCH = '# Architecture\nModule api/ never imports db/ directly.\n';
const FILES: Record<string, string> = {
  'specs/b.md': '# Spec B\nbody b\n',
  'docs/arch.md': ARCH,
  'docs/specs/nested.md': '# Nested\nnearest segment wins\n',
  'insights/c.md': '# Lesson C\n',
  // never listed: outside the default glob / not markdown / excluded dir
  'notes/readme.md': '# Not in a specs/docs/insights folder\n',
  'README.md': '# root readme\n',
  'docs/notes.txt': 'plain text',
  'node_modules/pkg/docs/x.md': '# dependency docs\n',
};

d('project context routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let cloneRoot: string;
  let outside: string;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    cloneRoot = await makeCloneRoot();
    outside = await mkdtemp(join(tmpdir(), 'devdigest-outside-'));
    app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new TempCloneGit(cloneRoot),
        github: new MockGitHubClient({ pulls: [] }),
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (cloneRoot) await rm(cloneRoot, { recursive: true, force: true });
    if (outside) await rm(outside, { recursive: true, force: true });
  });

  let seq = 0;
  async function mkAgent(name = `ctx-agent-${seq++}`) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'p' },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; version: number };
  }
  async function mkSkill(name: string, extra: Record<string, unknown> = {}) {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name, type: 'custom', body: `Rule of ${name}`, ...extra },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; version: number };
  }
  const put = (url: string, paths: string[]) => app.inject({ method: 'PUT', url, payload: { paths } });

  describe('repo docs', () => {
    it('lists matching Markdown docs sorted by path with type and token estimate (AC-003)', async () => {
      const repo = await insertRepo(pg.handle.db, workspaceId, cloneRoot, FILES);

      const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/project-docs` });
      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.reason).toBeUndefined();
      expect(body.truncated).toBe(false);
      expect(body.globs).toEqual(['**/{specs,docs,insights}/**/*.md']);
      expect(body.docs.map((x: { path: string }) => x.path)).toEqual([
        'docs/arch.md',
        'docs/specs/nested.md',
        'insights/c.md',
        'specs/b.md',
      ]);
      expect(body.docs.map((x: { type: string }) => x.type)).toEqual(['docs', 'specs', 'insights', 'specs']);
      for (const doc of body.docs) {
        expect(Number.isInteger(doc.tokens)).toBe(true);
        expect(doc.tokens).toBeGreaterThan(0);
      }
      // list and content agree on the estimate of the same file
      const arch = body.docs.find((x: { path: string }) => x.path === 'docs/arch.md');
      expect(arch.tokens).toBe(app.container.tokenizer.count(ARCH));
    });

    it('answers an empty list with reason "not_cloned" when the repo has no clone (AC-008)', async () => {
      const noPath = await insertRepo(pg.handle.db, workspaceId, cloneRoot);
      const res = await app.inject({ method: 'GET', url: `/repos/${noPath.id}/project-docs` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ docs: [], truncated: false, reason: 'not_cloned' });

      // clone_path recorded but the directory is no git clone (no `.git/`)
      const name = `pc-nogit-${seq++}`;
      await writeClone(cloneRoot, { owner: 'acme', name }, { 'docs/a.md': '# a' }, { gitDir: false });
      const [noGit] = await pg.handle.db
        .insert(t.repos)
        .values({
          workspaceId,
          owner: 'acme',
          name,
          fullName: `acme/${name}`,
          clonePath: join(cloneRoot, 'acme', name),
        })
        .returning();
      const res2 = await app.inject({ method: 'GET', url: `/repos/${noGit!.id}/project-docs` });
      expect(res2.json()).toMatchObject({ docs: [], reason: 'not_cloned' });
    });

    it('returns a doc as text + type + tokens; 400 for invalid paths; 404 for a valid missing one (AC-009, AC-010, AC-011)', async () => {
      const repo = await insertRepo(pg.handle.db, workspaceId, cloneRoot, FILES);
      const get = (path: string) =>
        app.inject({
          method: 'GET',
          url: `/repos/${repo.id}/project-docs/content?path=${encodeURIComponent(path)}`,
        });

      const ok = await get('docs/specs/nested.md');
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toEqual({
        path: 'docs/specs/nested.md',
        type: 'specs',
        tokens: app.container.tokenizer.count(FILES['docs/specs/nested.md']!),
        content: FILES['docs/specs/nested.md'],
      });

      for (const bad of [
        '../x.md',
        'docs/../../x.md',
        '/abs.md',
        'docs/a\0.md',
        'notes/readme.md', // matches no configured glob
        'README.md', // matches no configured glob
        'docs/notes.txt', // not Markdown
        'node_modules/pkg/docs/x.md', // excluded directory
        'docs\\arch.md',
      ]) {
        const res = await get(bad);
        expect(res.statusCode, `path ${JSON.stringify(bad)}`).toBe(400);
        expect(res.json().error.code).toBe('invalid_project_doc_path');
      }

      const missing = await get('docs/does-not-exist.md');
      expect(missing.statusCode).toBe(404);
    });

    it('never serves or lists a symlink, even one pointing at a real Markdown file (NFR-03)', async () => {
      const secret = join(outside, 'secret.md');
      await writeFile(secret, '# TOP SECRET outside the clone\n');
      const repo = await insertRepo(pg.handle.db, workspaceId, cloneRoot, FILES);
      const dir = join(cloneRoot, repo.owner, repo.name);
      await symlink(secret, join(dir, 'docs', 'evil.md'));
      // a directory symlink out of the clone, with a real doc behind it
      await mkdir(join(outside, 'docs'), { recursive: true });
      await writeFile(join(outside, 'docs', 'leak.md'), '# LEAK\n');
      await symlink(outside, join(dir, 'specs', 'linked'));

      const list = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/project-docs` })).json();
      const paths = list.docs.map((x: { path: string }) => x.path);
      expect(paths).not.toContain('docs/evil.md');
      expect(paths.some((p: string) => p.includes('linked'))).toBe(false);

      for (const path of ['docs/evil.md', 'specs/linked/docs/leak.md']) {
        const res = await app.inject({
          method: 'GET',
          url: `/repos/${repo.id}/project-docs/content?path=${encodeURIComponent(path)}`,
        });
        expect(res.statusCode, path).toBe(404);
        expect(res.body).not.toContain('SECRET');
        expect(res.body).not.toContain('LEAK');
      }
    });

    it('404s the content of a repo that is not cloned', async () => {
      const repo = await insertRepo(pg.handle.db, workspaceId, cloneRoot);
      const res = await app.inject({
        method: 'GET',
        url: `/repos/${repo.id}/project-docs/content?path=docs/arch.md`,
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('attachments', () => {
    it('agent: PUT stores the ordered list, a re-order keeps the new order, GET returns it (C-03)', async () => {
      const agent = await mkAgent();
      expect((await app.inject({ method: 'GET', url: `/agents/${agent.id}/context` })).json()).toEqual({
        paths: [],
        inherited: [],
      });

      const first = await put(`/agents/${agent.id}/context`, ['specs/b.md', 'docs/arch.md', 'insights/c.md']);
      expect(first.statusCode).toBe(200);
      expect(first.json().paths).toEqual(['specs/b.md', 'docs/arch.md', 'insights/c.md']);

      const reordered = await put(`/agents/${agent.id}/context`, ['insights/c.md', 'specs/b.md']);
      expect(reordered.json().paths).toEqual(['insights/c.md', 'specs/b.md']);
      const got = await app.inject({ method: 'GET', url: `/agents/${agent.id}/context` });
      expect(got.json().paths).toEqual(['insights/c.md', 'specs/b.md']);

      const cleared = await put(`/agents/${agent.id}/context`, []);
      expect(cleared.json().paths).toEqual([]);
    });

    it('skill: PUT stores the ordered list and GET returns it (C-04)', async () => {
      const skill = await mkSkill(`ctx-skill-${seq++}`);
      expect((await app.inject({ method: 'GET', url: `/skills/${skill.id}/context` })).json()).toEqual({
        paths: [],
      });
      const res = await put(`/skills/${skill.id}/context`, ['docs/arch.md', 'specs/b.md']);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ paths: ['docs/arch.md', 'specs/b.md'] });
      await put(`/skills/${skill.id}/context`, ['specs/b.md', 'docs/arch.md']);
      expect((await app.inject({ method: 'GET', url: `/skills/${skill.id}/context` })).json()).toEqual({
        paths: ['specs/b.md', 'docs/arch.md'],
      });
    });

    it('rejects 51 paths, a duplicate, `..`, absolute, NUL and non-matching paths with 400 and leaves the list unchanged (AC-040)', async () => {
      const agent = await mkAgent();
      const skill = await mkSkill(`ctx-skill-${seq++}`);
      const kept = ['docs/arch.md', 'specs/b.md'];
      await put(`/agents/${agent.id}/context`, kept);
      await put(`/skills/${skill.id}/context`, kept);

      const tooMany = Array.from({ length: 51 }, (_, i) => `docs/d${i}.md`);
      const invalid: Record<string, string[]> = {
        'more than 50 paths': tooMany,
        duplicate: ['docs/arch.md', 'docs/arch.md'],
        'parent segment': ['docs/arch.md', 'docs/../x.md'],
        'leading ..': ['../x.md'],
        absolute: ['/abs.md'],
        'NUL byte': ['docs/a\0.md'],
        'outside the globs': ['notes/readme.md'],
      };
      for (const [label, paths] of Object.entries(invalid)) {
        for (const base of [`/agents/${agent.id}/context`, `/skills/${skill.id}/context`]) {
          const res = await put(base, paths);
          expect(res.statusCode, `${label} → ${base}`).toBe(400);
          const after = await app.inject({ method: 'GET', url: base });
          expect(after.json().paths, `${label} → ${base} unchanged`).toEqual(kept);
        }
      }

      // exactly 50 valid unique paths is the accepted upper bound
      const fifty = tooMany.slice(0, 50);
      const okRes = await put(`/agents/${agent.id}/context`, fifty);
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().paths).toEqual(fifty);
    });

    it('does not bump agents.version / skills.version nor add an agent or skill version row (AC-024, AC-052)', async () => {
      const db = pg.handle.db;
      const agent = await mkAgent();
      const skill = await mkSkill(`ctx-skill-${seq++}`);
      const agentVersions = () =>
        db.select().from(t.agentVersions).where(eq(t.agentVersions.agentId, agent.id));
      const skillVersions = () =>
        db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, skill.id));
      const agentRowsBefore = (await agentVersions()).length;
      const skillRowsBefore = (await skillVersions()).length;

      await put(`/agents/${agent.id}/context`, ['docs/arch.md']);
      await put(`/agents/${agent.id}/context`, ['specs/b.md', 'docs/arch.md']);
      await put(`/skills/${skill.id}/context`, ['docs/arch.md']);
      await put(`/skills/${skill.id}/context`, []);
      await put(`/skills/${skill.id}/context`, ['specs/b.md', 'docs/arch.md']);

      const [a] = await db.select().from(t.agents).where(eq(t.agents.id, agent.id));
      const [s] = await db.select().from(t.skills).where(eq(t.skills.id, skill.id));
      expect(a!.version).toBe(agent.version);
      expect(s!.version).toBe(skill.version);
      expect((await agentVersions()).length).toBe(agentRowsBefore);
      expect((await skillVersions()).length).toBe(skillRowsBefore);
      // and the API view of the agent agrees
      const viaApi = (await app.inject({ method: 'GET', url: `/agents/${agent.id}` })).json();
      expect(viaApi.version).toBe(agent.version);
    });

    it('agent `inherited` lists every contributing skill per path and omits disabled and unlinked skills (AC-032, EC-14)', async () => {
      const agent = await mkAgent();
      const alpha = await mkSkill(`alpha-${seq++}`);
      const zeta = await mkSkill(`zeta-${seq++}`);
      const off = await mkSkill(`off-${seq++}`, { enabled: false });
      const unlinked = await mkSkill(`unlinked-${seq++}`);
      await put(`/skills/${alpha.id}/context`, ['docs/arch.md']);
      await put(`/skills/${zeta.id}/context`, ['docs/arch.md', 'specs/b.md']);
      await put(`/skills/${off.id}/context`, ['insights/c.md']);
      await put(`/skills/${unlinked.id}/context`, ['docs/specs/nested.md']);
      await put(`/agents/${agent.id}/context`, ['specs/b.md']);
      const link = await app.inject({
        method: 'POST',
        url: `/agents/${agent.id}/skills`,
        payload: { skill_ids: [alpha.id, zeta.id, off.id] },
      });
      expect(link.statusCode).toBe(200);

      const ctx = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/context` })).json();
      // own paths are not mixed with inherited ones
      expect(ctx.paths).toEqual(['specs/b.md']);
      const skillNamesOf = (path: string) =>
        ctx.inherited
          .find((i: { path: string }) => i.path === path)
          ?.skills.map((s: { id: string }) => s.id);
      expect(skillNamesOf('docs/arch.md')).toEqual([alpha.id, zeta.id]);
      expect(skillNamesOf('specs/b.md')).toEqual([zeta.id]);
      expect(skillNamesOf('insights/c.md')).toBeUndefined();
      expect(skillNamesOf('docs/specs/nested.md')).toBeUndefined();
      expect(ctx.inherited).toHaveLength(2);

      // a PUT response carries the same inherited view
      const afterPut = (await put(`/agents/${agent.id}/context`, ['docs/arch.md'])).json();
      expect(afterPut.inherited).toEqual(ctx.inherited);
    });
  });

  describe('usage (C-08)', () => {
    it('names direct and inheriting agents and the skills of a path; a disabled skill passes nothing to its agent', async () => {
      const path = `docs/usage-${seq++}.md`;
      const offPath = `docs/usage-${seq++}.md`;
      const direct = await mkAgent();
      const heir = await mkAgent();
      const on = await mkSkill(`use-on-${seq++}`);
      const off = await mkSkill(`use-off-${seq++}`, { enabled: false });
      await put(`/agents/${direct.id}/context`, [path]);
      await put(`/skills/${on.id}/context`, [path]);
      await put(`/skills/${off.id}/context`, [offPath]);
      await app.inject({ method: 'POST', url: `/agents/${heir.id}/skills`, payload: { skill_ids: [on.id, off.id] } });

      const res = await app.inject({ method: 'GET', url: '/project-docs/usage' });
      expect(res.statusCode).toBe(200);
      const of = (p: string) => res.json().find((u: { path: string }) => u.path === p);
      const ids = (users: { id: string }[]) => users.map((u) => u.id).sort();

      // both agents would get the doc in their next run
      expect(ids(of(path).agents)).toEqual([direct.id, heir.id].sort());
      expect(ids(of(path).skills)).toEqual([on.id]);
      // the disabled skill still holds the doc, but no agent inherits it
      expect(ids(of(offPath).skills)).toEqual([off.id]);
      expect(of(offPath).agents).toEqual([]);
    });

    it('leaves out agents and skills of another workspace', async () => {
      const db = pg.handle.db;
      const [other] = await db.insert(t.workspaces).values({ name: `usage-other-${seq++}` }).returning();
      const [agent] = await db
        .insert(t.agents)
        .values({ workspaceId: other!.id, name: 'x', provider: 'openai', model: 'm', systemPrompt: 'p' })
        .returning();
      await db.insert(t.agentContextDocs).values({ agentId: agent!.id, position: 0, path: 'docs/foreign.md' });

      const res = await app.inject({ method: 'GET', url: '/project-docs/usage' });
      // the foreign workspace's path must not leak
      expect(res.json().map((u: { path: string }) => u.path)).not.toContain('docs/foreign.md');
    });
  });

  describe('workspace isolation', () => {
    it('404s repo, agent and skill that belong to another workspace and writes nothing', async () => {
      const db = pg.handle.db;
      const [other] = await db.insert(t.workspaces).values({ name: `other-${seq++}` }).returning();
      const [repo] = await db
        .insert(t.repos)
        .values({ workspaceId: other!.id, owner: 'acme', name: `foreign-${seq}`, fullName: `acme/foreign-${seq}` })
        .returning();
      const [agent] = await db
        .insert(t.agents)
        .values({ workspaceId: other!.id, name: 'foreign-agent', provider: 'openai', model: 'm', systemPrompt: 'p' })
        .returning();
      const [skill] = await db
        .insert(t.skills)
        .values({
          workspaceId: other!.id,
          name: 'foreign-skill',
          description: '',
          type: 'custom',
          source: 'manual',
          body: 'b',
        })
        .returning();

      for (const url of [
        `/repos/${repo!.id}/project-docs`,
        `/repos/${repo!.id}/project-docs/content?path=docs/arch.md`,
        `/agents/${agent!.id}/context`,
        `/skills/${skill!.id}/context`,
      ]) {
        const res = await app.inject({ method: 'GET', url });
        expect(res.statusCode, url).toBe(404);
      }
      expect((await put(`/agents/${agent!.id}/context`, ['docs/arch.md'])).statusCode).toBe(404);
      expect((await put(`/skills/${skill!.id}/context`, ['docs/arch.md'])).statusCode).toBe(404);

      expect(
        await db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, agent!.id)),
      ).toEqual([]);
      expect(
        await db.select().from(t.skillContextDocs).where(eq(t.skillContextDocs.skillId, skill!.id)),
      ).toEqual([]);
    });
  });
});
