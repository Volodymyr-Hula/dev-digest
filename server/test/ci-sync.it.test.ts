import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { CiInstallation, CiRun, CiSyncResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitHubClient, MockRunnerBundleSource } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import {
  HEAD_SHA,
  RESULT_FILE,
  SENTINEL_GITHUB_TOKEN,
  SENTINEL_MODEL_KEY,
  ciResult,
  ciRun,
  manifestKey,
  publishRun,
  sentinelSecrets,
  zipOf,
} from './helpers/ci.js';

/**
 * Reading CI results from GitHub (specs/export-to-ci.md AC-060 to AC-072,
 * AC-081, AC-083), over HTTP on a real Postgres with a mocked GitHub.
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const ALPHA = 'acme/alpha';
const ZULU = 'acme/zulu';
const SEC = 'security-reviewer';
const STYLE = 'style-reviewer';

interface LogLine {
  level: string;
  obj: Record<string, unknown>;
  msg?: string;
}

d('CI result sync (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  let alphaId: string;
  /** PR #7 of acme/alpha, imported in DevDigest. */
  let prId: string;
  const gh = new MockGitHubClient({ pulls: [] });
  const logs: LogLine[] = [];
  const agentIds: string[] = [];

  /** An app whose request logger records into `logs`. */
  const startApp = async (): Promise<FastifyInstance> => {
    const built = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        github: gh,
        runnerBundle: new MockRunnerBundleSource(),
        secrets: sentinelSecrets,
      },
    });
    const record =
      (level: string) =>
      (obj: unknown, msg?: string) => {
        logs.push({ level, obj: obj as Record<string, unknown>, msg });
      };
    const logger = {
      level: 'info',
      silent: record('silent'),
      trace: record('trace'),
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
      fatal: record('fatal'),
      child: () => logger,
    };
    built.addHook('onRequest', async (req) => {
      req.log = logger as unknown as typeof req.log;
    });
    return built;
  };

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    workspaceId = ws!.id;
    app = await startApp();

    const addRepo = async (fullName: string) => {
      const [owner, name] = fullName.split('/') as [string, string];
      const [row] = await db
        .insert(t.repos)
        .values({ workspaceId, owner, name, fullName })
        .returning();
      return row!.id;
    };
    alphaId = await addRepo(ALPHA);
    await addRepo(ZULU);
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: alphaId,
        number: 7,
        title: 'Add limiter',
        author: 'marisa.koch',
        branch: 'feat/limiter',
        base: 'main',
        headSha: HEAD_SHA,
      })
      .returning();
    prId = pr!.id;
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  beforeEach(async () => {
    const db = pg.handle.db;
    await db.delete(t.ciRuns);
    await db.delete(t.ciInstallations);
    await db.delete(t.agentRuns);
    if (agentIds.length > 0) await db.delete(t.agents).where(inArray(t.agents.id, agentIds));
    agentIds.length = 0;
    logs.length = 0;
    gh.ci = {};
    gh.ciCalls.length = 0;
    gh.committed.length = 0;
    gh.openedPrs.length = 0;
  });

  // ---- helpers ----

  const addAgent = async (name: string): Promise<string> => {
    const [agent] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId,
        name,
        provider: 'openrouter',
        model: 'deepseek/deepseek-v4-flash',
        systemPrompt: 'Review the diff.',
      })
      .returning();
    agentIds.push(agent!.id);
    return agent!.id;
  };

  /** Install through the export route (zip), which leaves the installation pending. */
  const install = async (agentId: string, repo: string): Promise<CiInstallation> => {
    const res = await app.inject({
      method: 'POST',
      url: `/agents/${agentId}/export-ci`,
      payload: { repo, action: 'files' },
    });
    // The export the sync depends on succeeded.
    expect(res.statusCode).toBe(200);
    return res.json().installation as CiInstallation;
  };

  const installSecurity = async (repo = ALPHA): Promise<string> => {
    const id = await addAgent('Security Reviewer');
    await install(id, repo);
    return id;
  };

  const sync = async (target: FastifyInstance = app): Promise<CiSyncResult> => {
    const res = await target.inject({ method: 'POST', url: '/ci-runs/sync' });
    // A sync answers 200 even when a repository cannot be read.
    expect(res.statusCode).toBe(200);
    return res.json() as CiSyncResult;
  };

  const listRuns = async (query = '', target: FastifyInstance = app): Promise<CiRun[]> => {
    const res = await target.inject({ method: 'GET', url: `/ci-runs${query}` });
    // Listing the stored runs succeeds.
    expect(res.statusCode).toBe(200);
    return res.json() as CiRun[];
  };

  const installations = async (agentId: string): Promise<CiInstallation[]> => {
    const res = await app.inject({ method: 'GET', url: `/agents/${agentId}/ci-installations` });
    // Listing the installations succeeds.
    expect(res.statusCode).toBe(200);
    return res.json() as CiInstallation[];
  };

  const ciRows = async () => {
    const rows = await pg.handle.db.select().from(t.ciRuns);
    return rows.sort(
      (a, b) =>
        a.workflowRunId - b.workflowRunId ||
        a.runAttempt - b.runAttempt ||
        a.agentSlug.localeCompare(b.agentSlug),
    );
  };

  const agentRunRows = () =>
    pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.source, 'ci'));

  const calls = (method: string) => gh.ciCalls.filter((c) => c.method === method);

  // ---- a verified result ----

  it('AC-060 AC-061 AC-081: a verified result makes one agent_runs row (source ci) linked to one ci_runs row', async () => {
    const agentId = await installSecurity();
    const run = ciRun(ALPHA, { id: 100 });
    publishRun(gh, ALPHA, run, [{ slug: SEC, htmlUrl: 'https://github.com/acme/alpha/job/1' }]);
    // A job of the same run that belongs to no installed agent.
    gh.ci.jobs![100]!.push({ ...gh.ci.jobs![100]![0]!, id: 1, name: 'lint' });

    const outcome = await sync();

    // One result was read and stored; no repository failed.
    expect(outcome).toEqual({ runs_stored: 1, failed: [] });
    // The artifact was downloaded from GitHub under the 1 MB cap (NFR-03).
    expect(calls('downloadArtifact')).toHaveLength(1);
    expect(calls('downloadArtifact')[0]!.args[1]).toEqual({ maxBytes: 1_048_576 });

    const agentRuns = await agentRunRows();
    // Exactly one run record, carrying the values of the result.
    expect(agentRuns).toHaveLength(1);
    expect(agentRuns[0]).toMatchObject({
      workspaceId,
      agentId,
      prId,
      source: 'ci',
      status: 'done',
      model: 'deepseek/deepseek-v4-flash',
      tokensIn: 1200,
      tokensOut: 300,
      costUsd: 0.0042,
      durationMs: 45_000,
      findingsCount: 3,
      blockers: 1,
    });
    const rows = await ciRows();
    // Exactly one CI row (the unrelated job makes none), linked to that run record.
    expect(rows).toHaveLength(1);
    expect(rows[0]!.agentRunId).toBe(agentRuns[0]!.id);

    const [listed] = await listRuns();
    // The list carries every value the CI Runs page shows.
    expect(listed).toMatchObject({
      repo: ALPHA,
      repo_id: alphaId,
      pr_number: 7,
      head_sha: HEAD_SHA,
      agent_id: agentId,
      agent: 'Security Reviewer',
      status: 'succeeded',
      verdict: 'comment',
      failure_reason: null,
      findings_count: 3,
      critical: 1,
      warning: 2,
      suggestion: 0,
      cost_usd: 0.0042,
      duration_s: 45,
      ran_at: '2026-12-01T10:01:00.000Z',
      github_url: 'https://github.com/acme/alpha/job/1',
      source: 'ci',
    });
  });

  it('AC-061: a verified result without findings is stored as no_findings with its own agent_runs row', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [
      {
        slug: SEC,
        result: {
          verdict: 'approve',
          findings_count: 0,
          critical: 0,
          warning: 0,
          suggestion: 0,
          blockers: 0,
          cost_usd: null,
          tokens_in: null,
          tokens_out: null,
        },
      },
    ]);

    await sync();

    const [listed] = await listRuns();
    // A completed review with nothing to report; an unknown cost stays unknown.
    expect(listed).toMatchObject({ status: 'no_findings', verdict: 'approve', cost_usd: null });
    // It is still a verified result, so it has a run record.
    expect(await agentRunRows()).toHaveLength(1);
  });

  it('AC-068: a run of a PR that is not imported keeps its PR number and has no PR link', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, pullNumbers: [99] }), [
      { slug: SEC, result: { pr_number: 99 } },
    ]);

    await sync();

    const [listed] = await listRuns();
    // PR number is stored; there is no repo link to build a PR page from.
    expect(listed).toMatchObject({ pr_number: 99, repo_id: null, status: 'succeeded' });
    // Neither stored row points at an imported PR.
    expect((await ciRows())[0]!.prId).toBeNull();
    expect((await agentRunRows())[0]!.prId).toBeNull();
  });

  it('AC-063: a run whose pull_requests list is empty is resolved by its head branch', async () => {
    await installSecurity();
    await install(await addAgent('Style Reviewer'), ALPHA);
    gh.ci.branchPulls = {
      'feat/limiter': [
        { number: 3, head_sha: 'b'.repeat(40) },
        { number: 7, head_sha: HEAD_SHA },
      ],
    };
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, pullNumbers: [] }), [
      { slug: SEC },
      { slug: STYLE, conclusion: 'failure' },
    ]);

    await sync();

    const rows = await ciRows();
    // The result for PR #7 is verified against the branch's PR with the same head SHA.
    expect(rows[0]).toMatchObject({ agentSlug: SEC, status: 'succeeded', prNumber: 7, prId });
    // A failed job without a result gets the same PR.
    expect(rows[1]).toMatchObject({ agentSlug: STYLE, status: 'failed', prNumber: 7, prId });
  });

  it('AC-062: runs of another workflow, event or head repository are ignored', async () => {
    await installSecurity();
    const foreign = [
      ciRun(ALPHA, { id: 101, path: '.github/workflows/other.yml' }),
      ciRun(ALPHA, { id: 102, event: 'pull_request_target' }),
      ciRun(ALPHA, { id: 103, event: 'workflow_dispatch' }),
      ciRun(ALPHA, { id: 104, headRepo: 'mallory/alpha' }),
      ciRun(ALPHA, { id: 105, headRepo: null }),
    ];
    // Each foreign run carries a job and a result that would pass every other check.
    for (const run of foreign) {
      publishRun(gh, ALPHA, run, [{ slug: SEC, result: { repo: ALPHA } }]);
    }
    // GitHub may append "@<ref>" to the path of our own workflow.
    publishRun(
      gh,
      ALPHA,
      ciRun(ALPHA, { id: 106, path: '.github/workflows/devdigest-review.yml@refs/pull/7/merge' }),
      [{ slug: SEC }],
    );

    const outcome = await sync();

    // Only our own run is stored.
    expect(outcome).toEqual({ runs_stored: 1, failed: [] });
    expect((await ciRows()).map((r) => r.workflowRunId)).toEqual([106]);
    expect(await agentRunRows()).toHaveLength(1);
  });

  // ---- untrusted results ----

  it.each([
    ['repository', { repo: 'acme/other' }],
    ['PR number', { pr_number: 8 }],
    ['commit SHA', { head_sha: 'c'.repeat(40) }],
    ['workflow run', { workflow_run_id: 999 }],
    ['run attempt', { run_attempt: 2 }],
    ['agent slug', { agent_slug: 'someone-else' }],
  ])('AC-063: a forged %s gives "unverified result" and no agent_runs row', async (_, forged) => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC, result: forged }]);

    await sync();

    const [listed] = await listRuns();
    // The run is recorded as failed, taking no numbers from the forged result.
    expect(listed).toMatchObject({
      status: 'failed',
      failure_reason: 'unverified result',
      verdict: null,
      findings_count: null,
      cost_usd: null,
      pr_number: 7,
      head_sha: HEAD_SHA,
    });
    // Nothing forged reaches the run records.
    expect(await agentRunRows()).toEqual([]);
  });

  const valid = () => ciResult(ciRun(ALPHA, { id: 100 }), SEC, 1);

  it.each([
    ['is not JSON', () => ({ zip: zipOf({ [RESULT_FILE]: '{not json' }) })],
    ['lacks a required field', () => ({ result: { critical: undefined } })],
    ['has severity counts that do not add up', () => ({ result: { findings_count: 9 } })],
    ['is missing from the zip', () => ({ zip: zipOf({ 'other.json': JSON.stringify(valid()) }) })],
    [
      'is over 64 KB uncompressed',
      () => ({ result: { padding: 'x'.repeat(70_000) } }),
    ],
    [
      'comes in an artifact over 1 MB',
      () => ({
        // Noise does not compress: the zip itself is over the cap, whatever size is declared.
        zip: zipOf({
          [RESULT_FILE]: JSON.stringify(valid()),
          'noise.bin': pseudoRandom(1_200_000),
        }),
        artifact: { sizeBytes: 100 },
      }),
    ],
    ['is declared over 1 MB by GitHub', () => ({ artifact: { sizeBytes: 2_000_000 } })],
  ])('AC-064 NFR-03: a result that %s gives "invalid result"', async (_, make) => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC, ...make() }]);

    const outcome = await sync();

    // The sync itself succeeds.
    expect(outcome.failed).toEqual([]);
    const [listed] = await listRuns();
    // The run is recorded as failed with the reason of the contract.
    expect(listed).toMatchObject({ status: 'failed', failure_reason: 'invalid result' });
    // No run record for an invalid result.
    expect(await agentRunRows()).toEqual([]);
  });

  it('AC-061: NUL bytes in the artifact text do not break the sync', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [
      {
        slug: SEC,
        result: { agent: 'Sec\u0000urity', model: 'deep\u0000seek', version: '1\u0000' },
      },
    ]);

    const outcome = await sync();

    // The result is stored, not lost to a database error.
    expect(outcome).toEqual({ runs_stored: 1, failed: [] });
    const [agentRun] = await agentRunRows();
    // The model name is kept without the NUL byte.
    expect(agentRun!.model).toBe('deepseek');
    // The run shows as a normal completed one.
    expect((await listRuns())[0]).toMatchObject({ status: 'succeeded' });
  });

  // ---- stored once ----

  it('AC-065: a second sync changes nothing', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC }]);
    await sync();
    const before = { ci: await ciRows(), agent: await agentRunRows() };

    const second = await sync();

    // Nothing new was stored and both tables are byte for byte the same.
    expect(second).toEqual({ runs_stored: 0, failed: [] });
    expect(await ciRows()).toEqual(before.ci);
    expect(await agentRunRows()).toEqual(before.agent);
  });

  it('AC-065: a stored job stays as it is when its run is read again', async () => {
    await installSecurity();
    await install(await addAgent('Style Reviewer'), ALPHA);
    const run = ciRun(ALPHA, { id: 100, status: 'in_progress' });
    publishRun(gh, ALPHA, run, [{ slug: SEC }, { slug: STYLE, status: 'in_progress' }]);
    await sync();
    const before = (await ciRows()).find((r) => r.agentSlug === SEC)!;

    // The same repository, run, attempt and agent now upload different numbers.
    publishRun(gh, ALPHA, run, [{ slug: SEC, result: { cost_usd: 9, verdict: 'approve' } }]);
    gh.ciCalls.length = 0;
    const second = await sync();

    // The run is not final, so its jobs were read again.
    expect(calls('listWorkflowJobs')).toHaveLength(1);
    // The stored run is unchanged and no second run record exists.
    expect(second.runs_stored).toBe(0);
    expect((await ciRows()).find((r) => r.agentSlug === SEC)).toEqual(before);
    expect(await ciRows()).toHaveLength(2);
    expect(await agentRunRows()).toHaveLength(1);
  });

  it('AC-065 EC-06: a second attempt makes a second row and leaves the first', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC }]);
    await sync();
    const [first] = await ciRows();

    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, attempt: 2 }), [
      { slug: SEC, result: { verdict: 'approve' } },
    ]);
    const second = await sync();

    // The re-run is one new stored run.
    expect(second.runs_stored).toBe(1);
    const rows = await ciRows();
    // Attempt 1 is untouched, attempt 2 is its own row with its own run record.
    expect(rows.map((r) => [r.runAttempt, r.verdict])).toEqual([
      [1, 'comment'],
      [2, 'approve'],
    ]);
    expect(rows[0]).toEqual(first);
    expect(rows[1]!.agentRunId).not.toBe(rows[0]!.agentRunId);
    expect(await agentRunRows()).toHaveLength(2);
  });

  it('AC-065 EC-06: a job carried over to attempt 2 with the same times makes no second row', async () => {
    await installSecurity();
    await install(await addAgent('Style Reviewer'), ALPHA);
    const times = { startedAt: '2026-12-01T10:00:00Z', completedAt: '2026-12-01T10:00:30Z' };
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [
      { slug: SEC, conclusion: 'failure' },
      { slug: STYLE, ...times },
    ]);
    await sync();

    // "Re-run failed jobs": security runs again, style is listed again with its old times.
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, attempt: 2 }), [
      { slug: SEC },
      { slug: STYLE, ...times, result: false },
    ]);
    await sync();

    const rows = await ciRows();
    // Only the job that really ran again has a second row; style is not "result unavailable".
    expect(rows.map((r) => [r.agentSlug, r.runAttempt, r.status])).toEqual([
      [SEC, 1, 'failed'],
      [STYLE, 1, 'succeeded'],
      [SEC, 2, 'succeeded'],
    ]);
  });

  // ---- jobs without a result ----

  it.each(['failure', 'cancelled', 'timed_out'])(
    'AC-066: a job that ended as %s without a result is failed with that reason',
    async (conclusion) => {
      await installSecurity();
      publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [
        { slug: SEC, conclusion, upload: 'skipped' },
      ]);

      await sync();

      const [listed] = await listRuns();
      // The job's conclusion is the reason; there are no findings to show.
      expect(listed).toMatchObject({
        status: 'failed',
        failure_reason: conclusion,
        findings_count: null,
        verdict: null,
      });
      // No run record without a result.
      expect(await agentRunRows()).toEqual([]);
    },
  );

  it('AC-066: a blocked run is a completed review; a failed job with a non-blocking verdict is failed', async () => {
    await installSecurity();
    await install(await addAgent('Style Reviewer'), ALPHA);
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [
      { slug: SEC, conclusion: 'failure', result: { verdict: 'request_changes' } },
      { slug: STYLE, conclusion: 'failure', result: { verdict: 'comment' } },
    ]);

    await sync();

    const rows = await ciRows();
    // The gate failed the job, yet the review completed and keeps its verdict.
    expect(rows[0]).toMatchObject({
      agentSlug: SEC,
      status: 'succeeded',
      verdict: 'request_changes',
      failureReason: null,
    });
    // Without a blocking verdict the job failed for another reason: no trustworthy result.
    expect(rows[1]).toMatchObject({
      agentSlug: STYLE,
      status: 'failed',
      failureReason: 'failure',
      agentRunId: null,
    });
    // Only the blocked run has a run record.
    expect((await agentRunRows()).map((r) => r.id)).toEqual([rows[0]!.agentRunId]);
  });

  it.each([
    ['has expired', { artifact: { expired: true } }],
    ['is gone on download', { artifact: { gone: true } }],
    ['was deleted after a successful upload', { result: false as const }],
  ])('EC-11: an artifact that %s gives "result unavailable"', async (_, spec) => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC, ...spec }]);

    await sync();

    const [listed] = await listRuns();
    // Recorded as failed because the result can no longer be read.
    expect(listed).toMatchObject({ status: 'failed', failure_reason: 'result unavailable' });
    // No run record without a result.
    expect(await agentRunRows()).toEqual([]);
  });

  it.each([
    ['no upload step', false as const],
    ['a skipped upload step', 'skipped'],
  ])('EC-13: a successful job with %s stores nothing', async (_, upload) => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC, upload, result: false }]);

    const outcome = await sync();

    // The successful job is not shown.
    expect(outcome).toEqual({ runs_stored: 0, failed: [] });
    expect(await ciRows()).toEqual([]);
    expect(await agentRunRows()).toEqual([]);
  });

  it('EC-13: a running row disappears when its job succeeds without an upload', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, status: 'in_progress' }), [
      { slug: SEC, status: 'in_progress' },
    ]);
    await sync();
    // It was shown while in progress.
    expect(await listRuns()).toHaveLength(1);

    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC, upload: false, result: false }]);
    await sync();

    // A successful job without a result is not shown, also not as still running.
    expect(await listRuns()).toEqual([]);
  });

  // ---- running jobs ----

  it('AC-067 EC-12: a running run has no agent_runs row, survives a restart and is completed later', async () => {
    await installSecurity();
    await install(await addAgent('Style Reviewer'), ALPHA);
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, status: 'in_progress' }), [
      { slug: SEC, status: 'queued', startedAt: null },
      { slug: STYLE, status: 'in_progress' },
    ]);

    await sync();

    const running = await listRuns('?status=running');
    // Queued and in-progress jobs are both returned as running.
    expect(running.map((r) => r.agent).sort()).toEqual(['Security Reviewer', 'Style Reviewer']);
    // No run record exists while a job is not finished.
    expect(await agentRunRows()).toEqual([]);

    // A local run left 'running', to show that the restart really reaps.
    const [local] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, status: 'running', source: 'local' })
      .returning();
    const restarted = await startApp();
    try {
      const [reaped] = await pg.handle.db
        .select()
        .from(t.agentRuns)
        .where(eq(t.agentRuns.id, local!.id));
      // The boot reaper failed the orphaned local run...
      expect(reaped!.status).toBe('failed');
      const after = await listRuns('?status=running', restarted);
      // ...and left the CI runs running.
      expect(after.map((r) => r.id).sort()).toEqual(running.map((r) => r.id).sort());

      publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC }, { slug: STYLE }]);
      await sync(restarted);

      const done = await listRuns('', restarted);
      // The same rows are finished, not duplicated.
      expect(done.map((r) => r.id).sort()).toEqual(running.map((r) => r.id).sort());
      expect(done.map((r) => r.status)).toEqual(['succeeded', 'succeeded']);
      // Each finished run now has its own run record.
      expect(await agentRunRows()).toHaveLength(2);
    } finally {
      await restarted.close();
    }
  });

  it('AC-067 NFR-04: a running run that left the listing is still completed', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, status: 'in_progress' }), [
      { slug: SEC, status: 'in_progress' },
    ]);
    await sync();

    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC }]);
    gh.ci.runs![ALPHA] = [];
    await sync();

    // The not-yet-final run is read by its id and finished.
    expect((await listRuns()).map((r) => r.status)).toEqual(['succeeded']);
    expect(await agentRunRows()).toHaveLength(1);
  });

  // ---- installations ----

  it('AC-070: the installation turns active once its manifest is on the default branch', async () => {
    const agentId = await installSecurity();
    gh.ci.defaultBranch = 'trunk';

    await sync();

    // Without the manifest the installation stays pending.
    expect((await installations(agentId))[0]!.state).toBe('pending');

    gh.ci.files = { [manifestKey(ALPHA, SEC)]: 'name: Security Reviewer\n' };
    gh.ciCalls.length = 0;
    await sync();

    // The manifest is looked up on the repository's default branch.
    expect(calls('getFileText')[0]!.args).toEqual(['.devdigest/agents/security-reviewer.yaml', 'trunk']);
    // Found there, the installation is active.
    expect((await installations(agentId))[0]!.state).toBe('active');
  });

  it('EC-05: a setup PR closed without merge leaves it pending; a new export starts from the default branch', async () => {
    const agentId = await installSecurity();
    // No open PR any more and no manifest on the default branch.
    gh.ci.openPr = null;

    await sync();

    // The closed setup PR does not activate anything.
    expect((await installations(agentId))[0]!.state).toBe('pending');

    const res = await app.inject({
      method: 'POST',
      url: `/agents/${agentId}/export-ci`,
      payload: { repo: ALPHA, action: 'open_pr' },
    });

    // The new export succeeds.
    expect(res.statusCode).toBe(200);
    // Its commit is rebuilt from the default branch and a new setup PR is opened into it.
    expect(gh.committed[0]).toMatchObject({ base: 'main', startFrom: 'base' });
    expect(gh.openedPrs[0]).toMatchObject({ base: 'main' });
  });

  it('EC-08: a deleted agent\'s results are ignored and its stored runs stay', async () => {
    const securityId = await installSecurity();
    await install(await addAgent('Style Reviewer'), ALPHA);
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC }, { slug: STYLE }]);
    await sync();

    const deleted = await app.inject({ method: 'DELETE', url: `/agents/${securityId}` });
    // The agent is deleted in the studio.
    expect(deleted.statusCode).toBe(200);

    // Its job is still in the repository and keeps running.
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 101 }), [{ slug: SEC }, { slug: STYLE }]);
    const outcome = await sync();

    // Only the remaining agent's result is stored.
    expect(outcome).toEqual({ runs_stored: 1, failed: [] });
    const rows = await ciRows();
    expect(rows.map((r) => [r.workflowRunId, r.agentSlug])).toEqual([
      [100, SEC],
      [100, STYLE],
      [101, STYLE],
    ]);
    // The stored run of the deleted agent keeps its name and values, without the links.
    expect(rows[0]).toMatchObject({
      agentName: 'Security Reviewer',
      agentId: null,
      ciInstallationId: null,
      status: 'succeeded',
      findingsCount: 3,
    });
    // Run records of earlier reviews stay as well.
    expect(await agentRunRows()).toHaveLength(3);
  });

  it('EC-08 NFR-09: a run that was in progress when its agent was deleted does not stay running', async () => {
    const securityId = await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, status: 'in_progress' }), [
      { slug: SEC, status: 'in_progress', conclusion: null },
    ]);
    await sync();
    // The job is shown while it runs.
    expect((await ciRows()).map((r) => r.status)).toEqual(['running']);

    await app.inject({ method: 'DELETE', url: `/agents/${securityId}` });
    logs.length = 0;
    await sync();

    // No sync reads this job any more, so the row is closed and says why.
    expect(await ciRows()).toMatchObject([{ status: 'failed', failureReason: 'agent deleted' }]);
    // The sync log names the rejected run and the reason.
    expect(logs.filter((l) => l.msg === 'ci sync').map((l) => l.obj.rejected)).toEqual([
      [{ repo: ALPHA, run: 100, attempt: 1, agent: SEC, reason: 'agent deleted' }],
    ]);
  });

  it('EC-11 NFR-09: a running run that left the listing and answers 404 becomes "result unavailable"', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100, status: 'in_progress' }), [
      { slug: SEC, status: 'in_progress' },
    ]);
    await sync();
    // The job is shown while it runs.
    expect((await ciRows()).map((r) => r.status)).toEqual(['running']);

    // The run is deleted on GitHub: not listed any more, and its jobs are not found.
    gh.ci.runs![ALPHA] = [];
    gh.ci.onCall = (call) => {
      if (call.method === 'listWorkflowJobs') {
        throw Object.assign(new Error('Not Found'), { status: 404 });
      }
    };
    logs.length = 0;
    const outcome = await sync();

    // A deleted run is not a failure to read the repository.
    expect(outcome.failed).toEqual([]);
    // The row is closed with the reason, and there is no run record.
    expect(await ciRows()).toMatchObject([{ status: 'failed', failureReason: 'result unavailable' }]);
    expect(await agentRunRows()).toEqual([]);
    // The sync log names the rejected run and the reason.
    expect(logs.filter((l) => l.msg === 'ci sync').map((l) => l.obj.rejected)).toEqual([
      [{ repo: ALPHA, run: 100, attempt: 1, agent: SEC, reason: 'result unavailable' }],
    ]);
  });

  // ---- failures and concurrency ----

  it('AC-071: a repository that cannot be read does not stop the other', async () => {
    const agentId = await installSecurity(ALPHA);
    await install(agentId, ZULU);
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC }]);
    await sync();

    publishRun(gh, ZULU, ciRun(ZULU, { id: 200 }), [{ slug: SEC }]);
    gh.ci.onCall = (call) => {
      if (call.repo === ALPHA) {
        throw Object.assign(new Error('Resource not accessible'), { status: 403 });
      }
    };
    const outcome = await sync();

    // The readable repository is stored.
    expect(outcome.runs_stored).toBe(1);
    // The other one is named with GitHub's reason.
    expect(outcome.failed).toEqual([
      { repo: ALPHA, reason: expect.stringContaining('Resource not accessible') },
    ]);
    // Its earlier runs are kept.
    expect((await ciRows()).map((r) => r.repo)).toEqual([ALPHA, ZULU]);
  });

  it('AC-072: a sync requested while one is running gets that sync\'s outcome from one read', async () => {
    await installSecurity();
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 100 }), [{ slug: SEC }]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    gh.ci.onCall = async (call) => {
      if (call.method === 'listWorkflowRuns') await gate;
    };
    // Used only to know when the second request has reached the sync.
    const requested = vi.spyOn(app.container.ciSyncService, 'sync');

    const first = sync();
    const second = sync();
    try {
      await vi.waitFor(() => expect(requested).toHaveBeenCalledTimes(2), { timeout: 10_000 });
    } finally {
      release();
    }
    const outcomes = await Promise.all([first, second]);
    requested.mockRestore();

    // Both callers get the same outcome.
    expect(outcomes).toEqual([
      { runs_stored: 1, failed: [] },
      { runs_stored: 1, failed: [] },
    ]);
    // GitHub was read once and one run was stored.
    expect(calls('listWorkflowRuns')).toHaveLength(1);
    expect(calls('downloadArtifact')).toHaveLength(1);
    expect(await ciRows()).toHaveLength(1);

    await sync();
    // A request after the sync has ended reads again.
    expect(calls('listWorkflowRuns')).toHaveLength(2);
  });

  it('NFR-04: the first sync reads the 50 newest runs, later ones only runs not yet final', async () => {
    await installSecurity();
    // 60 runs, listed newest first; the newest one is still in progress.
    for (let id = 1001; id <= 1059; id++) {
      publishRun(gh, ALPHA, ciRun(ALPHA, { id }), [{ slug: SEC, conclusion: 'failure' }]);
    }
    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 1060, status: 'in_progress' }), [
      { slug: SEC, status: 'in_progress' },
    ]);

    const first = await sync();

    // One page of 50 is listed.
    expect(calls('listWorkflowRuns').map((c) => c.args[1])).toEqual([{ page: 1, perPage: 50 }]);
    // Only the 50 newest runs are read and stored.
    const readIds = calls('listWorkflowJobs')
      .map((c) => c.args[0] as number)
      .sort((a, b) => a - b);
    expect(readIds).toEqual(Array.from({ length: 50 }, (_, i) => 1011 + i));
    expect(first.runs_stored).toBe(50);

    gh.ciCalls.length = 0;
    await sync();

    // The settled runs are not read again; only the unfinished one is.
    expect(calls('listWorkflowJobs').map((c) => c.args[0])).toEqual([1060]);
    expect(calls('downloadArtifact')).toEqual([]);

    publishRun(gh, ALPHA, ciRun(ALPHA, { id: 1060 }), [{ slug: SEC, conclusion: 'failure' }]);
    await sync();
    gh.ciCalls.length = 0;
    await sync();

    // Once every run is final, no jobs are listed at all.
    expect(calls('listWorkflowJobs')).toEqual([]);
  });

  // ---- security and observability ----

  it('NFR-05: POST /ci-runs/sync ignores a body, and no route takes a result', async () => {
    await installSecurity();
    const forged = valid();

    const res = await app.inject({
      method: 'POST',
      url: '/ci-runs/sync',
      payload: { ...forged, runs: [forged], repo: ALPHA },
    });

    // The body changes nothing: GitHub has no runs, so nothing is stored.
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ runs_stored: 0, failed: [] });
    expect(await ciRows()).toEqual([]);
    expect(await agentRunRows()).toEqual([]);

    const post = await app.inject({ method: 'POST', url: '/ci-runs', payload: forged });
    // There is no route that accepts a result.
    expect(post.statusCode).toBe(404);
  });

  it('NFR-09: each sync logs repositories read, runs stored and rejected runs with their reason', async () => {
    const agentId = await installSecurity(ALPHA);
    await install(agentId, ZULU);
    publishRun(gh, ZULU, ciRun(ZULU, { id: 200 }), [{ slug: SEC }]);
    publishRun(gh, ZULU, ciRun(ZULU, { id: 201 }), [
      { slug: SEC, result: { head_sha: 'c'.repeat(40) } },
    ]);
    gh.ci.onCall = (call) => {
      if (call.repo === ALPHA) throw Object.assign(new Error('Bad gateway'), { status: 502 });
    };

    await sync();

    const lines = logs.filter((l) => l.msg === 'ci sync');
    // One line for the sync.
    expect(lines).toHaveLength(1);
    // It counts what was read and stored and says why a run was rejected.
    expect(lines[0]!.obj).toEqual({
      repos_read: 1,
      runs_stored: 2,
      rejected: [
        { repo: ZULU, run: 201, attempt: 1, agent: SEC, reason: 'unverified result' },
      ],
      failed: [{ repo: ALPHA, reason: expect.stringContaining('Bad gateway') }],
    });
  });

  it('NFR-01: no token or model key reaches the log, a response or a stored row', async () => {
    const agentId = await installSecurity(ALPHA);
    await install(agentId, ZULU);
    // The result smuggles secrets in fields outside the contract.
    publishRun(gh, ZULU, ciRun(ZULU, { id: 200 }), [
      { slug: SEC, result: { github_token: SENTINEL_GITHUB_TOKEN, key: SENTINEL_MODEL_KEY } },
    ]);
    // A GitHub client error carries the request it failed on, with its credentials.
    gh.ci.onCall = (call) => {
      if (call.repo !== ALPHA) return;
      throw Object.assign(new Error('Bad credentials'), {
        status: 401,
        request: { headers: { authorization: `token ${SENTINEL_GITHUB_TOKEN}` } },
      });
    };

    const outcome = await sync();

    // Both paths ran: one stored run, one failed repository, one log line.
    expect(outcome.runs_stored).toBe(1);
    expect(outcome.failed).toHaveLength(1);
    expect(logs.filter((l) => l.msg === 'ci sync')).toHaveLength(1);
    const exposed = JSON.stringify({
      outcome,
      logs,
      runs: await listRuns(),
      installations: await installations(agentId),
      ciRows: await ciRows(),
      agentRuns: await agentRunRows(),
    });
    // Neither sentinel appears anywhere outside the secrets provider.
    expect(exposed).not.toContain(SENTINEL_GITHUB_TOKEN);
    expect(exposed).not.toContain(SENTINEL_MODEL_KEY);
  });

  // ---- listing ----

  it('AC-081 AC-083: GET /ci-runs is newest first and applies each filter', async () => {
    const secId = await installSecurity(ALPHA);
    const styleId = await addAgent('Style Reviewer');
    const styleInstall = await install(styleId, ZULU);
    const secInstall = (await installations(secId))[0]!;

    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    const add = async (
      key: number,
      hours: number,
      repo: string,
      agent: 'sec' | 'style',
      status: 'succeeded' | 'failed' | 'no_findings' | 'running',
    ) => {
      await pg.handle.db.insert(t.ciRuns).values({
        workspaceId,
        repo,
        workflowRunId: key,
        runAttempt: 1,
        agentSlug: agent === 'sec' ? SEC : STYLE,
        agentName: agent,
        agentId: agent === 'sec' ? secId : styleId,
        ciInstallationId: agent === 'sec' ? secInstall.id : styleInstall.id,
        status,
        ranAt: ago(hours),
        source: 'ci',
      });
    };
    // Inserted out of time order; the number is the workflow run id.
    await add(3, 24 * 10, ALPHA, 'style', 'no_findings');
    await add(1, 24, ALPHA, 'sec', 'succeeded');
    await add(4, 24 * 40, ALPHA, 'sec', 'succeeded');
    await add(5, 2, ZULU, 'sec', 'running');
    await add(2, 24 * 3, ZULU, 'style', 'failed');

    const byRunId = new Map(
      (await pg.handle.db.select().from(t.ciRuns)).map(
        (r) => [r.id, r.workflowRunId],
      ),
    );
    const ids = async (query: string) => (await listRuns(query)).map((r) => byRunId.get(r.id));

    // No filter: newest first.
    expect(await ids('')).toEqual([5, 1, 2, 3, 4]);
    // Period.
    expect(await ids('?days=7')).toEqual([5, 1, 2]);
    expect(await ids('?days=30')).toEqual([5, 1, 2, 3]);
    // Agent.
    expect(await ids(`?agent_id=${styleId}`)).toEqual([2, 3]);
    // Repository.
    expect(await ids(`?repo=${encodeURIComponent(ZULU)}`)).toEqual([5, 2]);
    // Status.
    expect(await ids('?status=succeeded')).toEqual([1, 4]);
    expect(await ids('?status=failed')).toEqual([2]);
    // Installation.
    expect(await ids(`?installation_id=${styleInstall.id}`)).toEqual([2, 3]);
    // Filters combine; a combination with no match is empty.
    expect(await ids(`?days=30&repo=${encodeURIComponent(ALPHA)}&agent_id=${styleId}`)).toEqual([3]);
    expect(await ids('?status=running&days=30&repo=acme%2Falpha')).toEqual([]);

    for (const query of ['?status=bogus', '?days=0', '?agent_id=nope']) {
      const res = await app.inject({ method: 'GET', url: `/ci-runs${query}` });
      // An invalid filter is refused instead of being ignored.
      expect(res.statusCode).toBe(422);
    }
  });
});

/** Deterministic bytes that deflate cannot shrink (xorshift). */
function pseudoRandom(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let x = 2_463_534_242;
  for (let i = 0; i < length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 0xff;
  }
  return out;
}
