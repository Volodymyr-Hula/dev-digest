import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INSTRUCTIONS } from '../src/server.js';
import * as schemas from '../src/tool-schemas.js';
import { blastBody, createFakeApi, FAKE_BASE_URL, PULL_ID, SECRET_PROMPT, type FakeApi } from './helpers/fake-api.js';
import { callTool, connect, steppingClock, text } from './helpers/mcp-client.js';

const REPO = 'owner/name';
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((c) => c()));
});

async function setup(opts: Parameters<typeof connect>[1] = {}, fake: FakeApi = createFakeApi()) {
  const h = await connect(fake, opts);
  closers.push(h.close);
  return { fake, ...h };
}

describe('tools/list and server metadata (FR-002 to FR-007)', () => {
  it('lists exactly the five tools, with annotations, titles, described inputs and output schemas', async () => {
    const { client } = await setup();
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

    expect(Object.keys(byName).sort()).toEqual(
      ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'].sort(),
    );
    expect(byName).not.toHaveProperty('list_prs');
    expect(byName).not.toHaveProperty('list_repos');

    for (const name of ['list_agents', 'get_findings', 'get_conventions', 'get_blast_radius']) {
      expect(byName[name]?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    }
    expect(byName['run_agent_on_pr']?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });

    for (const t of tools) {
      expect(t.title, t.name).toBeTruthy();
      expect(t.description, t.name).toBeTruthy();
      expect(t.outputSchema, t.name).toBeDefined();
      const props = (t.inputSchema.properties ?? {}) as Record<string, { description?: string }>;
      for (const [field, def] of Object.entries(props)) {
        expect(def.description, `${t.name}.${field}`).toBeTruthy();
      }
    }
  });

  it('sends non-empty instructions within the 4096-char limit', async () => {
    const { client } = await setup();
    const instructions = client.getInstructions();
    expect(instructions).toBe(INSTRUCTIONS);
    expect(instructions?.length).toBeGreaterThan(0);
    expect(instructions!.length).toBeLessThanOrEqual(4096);
    expect((instructions!.match(/[.!?](\s|$)/g) ?? []).length).toBeLessThanOrEqual(3);
  });

  it('rejects a repo that is not owner/name before the handler runs (no API call)', async () => {
    const { client, fake } = await setup();
    const outcome = await callTool(client, 'get_findings', {
      repo: 'https://github.com/owner/name',
      pr_number: 3,
    }).then(
      (r) => ({ rejected: false, isError: r.isError }),
      () => ({ rejected: true, isError: undefined }),
    );
    expect(outcome.rejected || outcome.isError).toBe(true);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('list_agents (FR-008)', () => {
  it('returns id, name, description, enabled, model only: system_prompt never appears anywhere', async () => {
    const { client } = await setup();
    const r = await callTool(client, 'list_agents');
    expect(r.isError).toBeFalsy();
    const agents = (r.structuredContent as { agents: Record<string, unknown>[] }).agents;
    expect(agents.map((a) => a.name)).toEqual([
      'General Reviewer',
      'Security Reviewer',
      'Performance Reviewer',
      'API Contract Reviewer',
    ]);
    for (const a of agents) expect(Object.keys(a).sort()).toEqual(['description', 'enabled', 'id', 'model', 'name']);
    expect(agents.find((a) => a.id === 'a-api')?.enabled).toBe(false);
    expect(JSON.stringify(r)).not.toContain(SECRET_PROMPT);
    expect(JSON.parse(text(r))).toEqual(r.structuredContent);
    z.object(schemas.listAgentsOutput).parse(r.structuredContent);
  });
});

describe('run_agent_on_pr', () => {
  const args = { repo: REPO, pr_number: 3, agent: 'Security Reviewer' };

  it('starts exactly one run with body { agentId } and returns counts that exclude dismissed findings', async () => {
    const { client, fake } = await setup();
    const r = await callTool(client, 'run_agent_on_pr', { ...args, agent: '  security reviewer ' });

    expect(r.isError).toBeFalsy();
    const posts = fake.calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ path: `/pulls/${PULL_ID}/review`, body: { agentId: 'a-sec' } });
    expect(JSON.stringify(posts[0]?.body)).not.toContain('all');

    // fixture: 2 CRITICAL (1 dismissed) + 1 WARNING + total 3 rows, run row says findings_count 3
    expect(r.structuredContent).toEqual({
      run_id: 'run-new-1',
      agent_name: 'Security Reviewer',
      status: 'done',
      verdict: 'request_changes',
      score: 40,
      counts: { critical: 1, warning: 1, suggestion: 0 },
      findings_count: 2,
      duration_ms: 3100,
    });
    expect(JSON.parse(text(r))).toEqual(r.structuredContent);
    z.object(schemas.runAgentOutput).parse(r.structuredContent);
  });

  it('polls GET /pulls/:id/runs until the run leaves running', async () => {
    const { client, fake } = await setup();
    fake.state.startPollsUntilDone = 4;
    await callTool(client, 'run_agent_on_pr', args);
    expect(fake.count('GET', /\/runs$/)).toBe(4);
  });

  it('unknown agent: isError listing all agent names, and no POST', async () => {
    const { client, fake } = await setup();
    const r = await callTool(client, 'run_agent_on_pr', { ...args, agent: 'Typo Reviewer' });
    expect(r.isError).toBe(true);
    for (const n of ['General Reviewer', 'Security Reviewer', 'Performance Reviewer', 'API Contract Reviewer']) {
      expect(text(r)).toContain(n);
    }
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('disabled agent: isError naming it and the enabled ones, and no POST', async () => {
    const { client, fake } = await setup();
    const r = await callTool(client, 'run_agent_on_pr', { ...args, agent: 'API Contract Reviewer' });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('API Contract Reviewer');
    expect(text(r)).toMatch(/disabled/i);
    expect(text(r)).toContain('Security Reviewer');
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('repo not imported: isError with import hint and the imported repos, no POST', async () => {
    const { client, fake } = await setup();
    const r = await callTool(client, 'run_agent_on_pr', { ...args, repo: 'nobody/none' });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/import/i);
    expect(text(r)).toContain('owner/name');
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('PR not synced (id null or absent): isError telling to open the repo in DevDigest, no POST', async () => {
    const { client, fake } = await setup();
    for (const pr_number of [4, 999]) {
      const r = await callTool(client, 'run_agent_on_pr', { ...args, pr_number });
      expect(r.isError).toBe(true);
      expect(text(r)).toMatch(/open the repo in DevDigest/i);
    }
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('a failed run returns isError with the run error', async () => {
    const { client, fake } = await setup();
    fake.state.startTerminalStatus = 'failed';
    fake.state.startError = 'LLM provider timeout';
    const r = await callTool(client, 'run_agent_on_pr', args);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('LLM provider timeout');
  });

  it('a cancelled run returns isError with the run error', async () => {
    const { client, fake } = await setup();
    fake.state.startTerminalStatus = 'cancelled';
    fake.state.startError = 'Cancelled by user';
    const r = await callTool(client, 'run_agent_on_pr', args);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('Cancelled by user');
  });

  it('a reaped run (failed, error null) says it was interrupted and suggests retrying', async () => {
    const { client, fake } = await setup();
    fake.state.startTerminalStatus = 'failed';
    fake.state.startError = null;
    const r = await callTool(client, 'run_agent_on_pr', args);
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/interrupted/i);
    expect(text(r)).toMatch(/retry/i);
  });

  it('timeout: isError with the run_id and a pointer to get_findings; the run is not cancelled', async () => {
    const { client, fake } = await setup({ runTimeoutMs: 3000, now: steppingClock(1000) });
    fake.state.startPollsUntilDone = Infinity;
    const r = await callTool(client, 'run_agent_on_pr', args);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('run-new-1');
    expect(text(r)).toContain('get_findings');
    expect(fake.count('POST', /\/cancel$/)).toBe(0);
  });

  it('done but no review row yet after re-fetching: still done, verdict/score null, zero counts, findings_count from the run row', async () => {
    const { client, fake } = await setup();
    fake.state.storeReviewOnDone = false;
    const r = await callTool(client, 'run_agent_on_pr', args);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({
      status: 'done',
      verdict: null,
      score: null,
      counts: { critical: 0, warning: 0, suggestion: 0 },
      findings_count: 3,
    });
    expect(fake.count('GET', /\/reviews$/)).toBeGreaterThan(1);
  });

  it('run disappearing from the list yields isError "no longer exists"', async () => {
    const { client, fake } = await setup();
    fake.faults.override = (c) => {
      if (c.method === 'GET' && c.path.endsWith('/runs')) {
        return new Response('[]', { status: 200 });
      }
      return undefined;
    };
    const r = await callTool(client, 'run_agent_on_pr', args);
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/no longer exists/i);
  });

  it('API going down mid-poll: unreachable text that still carries the run_id', async () => {
    const { client, fake } = await setup();
    fake.faults.override = (c) => (c.method === 'GET' && c.path.endsWith('/runs') ? 'reject' : undefined);
    const r = await callTool(client, 'run_agent_on_pr', args);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('./scripts/dev.sh');
    expect(text(r)).toContain('run-new-1');
  });

  it('429 on the review start: rate-limit text, no polling', async () => {
    const { client, fake } = await setup();
    fake.faults.status429 = true;
    const r = await callTool(client, 'run_agent_on_pr', args);
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/rate limit/i);
    expect(text(r)).toMatch(/minute/i);
    expect(fake.count('GET', /\/runs$/)).toBe(0);
  });

  it('cancelling the tool call sends exactly one POST /runs/:id/cancel for the started run and stops polling', async () => {
    const { client, fake } = await setup({
      pollIntervalMs: 5,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    fake.state.startPollsUntilDone = Infinity;
    const ctrl = new AbortController();
    const pending = callTool(client, 'run_agent_on_pr', args, { signal: ctrl.signal });
    const settled = pending.then(
      () => 'resolved',
      () => 'rejected',
    );

    await expect.poll(() => fake.count('GET', /\/runs$/), { timeout: 2000 }).toBeGreaterThan(0);
    ctrl.abort();
    expect(await settled).toBe('rejected');

    await expect.poll(() => fake.count('POST', /\/cancel$/), { timeout: 2000 }).toBe(1);
    const pollsAtCancel = fake.count('GET', /\/runs$/);
    await new Promise((r) => setTimeout(r, 60));
    expect(fake.count('POST', /\/cancel$/)).toBe(1);
    expect(fake.calls.find((c) => c.path.endsWith('/cancel'))?.path).toBe('/runs/run-new-1/cancel');
    expect(fake.count('GET', /\/runs$/)).toBeLessThanOrEqual(pollsAtCancel + 1);
  });
});

describe('get_findings (FR-020 to FR-023)', () => {
  const args = { repo: REPO, pr_number: 3 };
  type Out = { reviews: { run_id: string | null; agent_name: string | null; findings: Record<string, string>[] }[] };

  it('returns the latest review per agent plus the null-agent bucket, no summary reviews, no dismissed findings', async () => {
    const { client } = await setup();
    const r = await callTool(client, 'get_findings', args);
    expect(r.isError).toBeFalsy();
    const { reviews } = r.structuredContent as Out;

    expect(reviews).toHaveLength(2);
    const sec = reviews.find((x) => x.agent_name === 'Security Reviewer')!;
    const bucket = reviews.find((x) => x.agent_name === null)!;
    expect(sec.run_id).toBe('run-sec-2'); // newer of the two Security reviews
    expect(bucket.findings.map((f) => f.title)).toEqual(['Seeded warning']);

    const all = JSON.stringify(r);
    expect(all).not.toContain('Dismissed critical');
    expect(all).not.toContain('Old critical');
    expect(all).not.toContain('Summary-only critical');
    z.object(schemas.getFindingsOutput).parse(r.structuredContent);
    expect(JSON.parse(text(r))).toEqual(r.structuredContent);
  });

  it('findings carry exactly severity/title/file/lines/rationale, sorted CRITICAL -> WARNING -> SUGGESTION', async () => {
    const { client } = await setup();
    const { reviews } = (await callTool(client, 'get_findings', args)).structuredContent as Out;
    const findings = reviews.find((x) => x.agent_name === 'Security Reviewer')!.findings;

    expect(findings.map((f) => f.severity)).toEqual(['CRITICAL', 'WARNING', 'SUGGESTION']);
    for (const f of findings) expect(Object.keys(f).sort()).toEqual(['file', 'lines', 'rationale', 'severity', 'title']);
    expect(findings[0]).toEqual({
      severity: 'CRITICAL',
      title: 'Unsanitised redirect',
      file: 'src/db.ts',
      lines: '10-12',
      rationale: 'Open redirect.',
    });
    expect(findings[2]?.lines).toBe('7'); // start === end collapses to one number
  });

  it('caps a long rationale at 600 chars plus an ellipsis, and leaves a short one alone', async () => {
    const { client } = await setup();
    const { reviews } = (await callTool(client, 'get_findings', args)).structuredContent as Out;
    const findings = reviews.find((x) => x.agent_name === 'Security Reviewer')!.findings;
    const long = findings.find((f) => f.title === 'Long rationale')!;
    expect(long.rationale).toBe(`${'x'.repeat(600)}…`);
    expect(findings.find((f) => f.title === 'Unsanitised redirect')?.rationale).toBe('Open redirect.');
  });

  it('run_id returns just that run\'s review', async () => {
    const { client } = await setup();
    const r = await callTool(client, 'get_findings', { ...args, run_id: 'run-sec-1' });
    const { reviews } = r.structuredContent as Out;
    expect(reviews).toHaveLength(1);
    expect(reviews[0]?.run_id).toBe('run-sec-1');
    expect(reviews[0]?.findings.map((f) => f.title)).toEqual(['Old critical']);
  });

  it.each([
    ['run-running', /still running/i],
    ['run-failed', /LLM provider timeout/],
    ['run-reaped', /interrupted/i],
    ['run-cancelled', /Cancelled by user/],
    ['run-nope', /no such run/i],
  ])('run_id %s without a review row gives an isError explaining why', async (run_id, re) => {
    const { client } = await setup();
    const r = await callTool(client, 'get_findings', { ...args, run_id });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(re);
  });

  it('a PR with no reviews at all: isError pointing at run_agent_on_pr', async () => {
    const { client } = await setup();
    const r = await callTool(client, 'get_findings', { ...args, pr_number: 5 });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('run_agent_on_pr');
  });
});

describe('get_conventions (FR-024, FR-025)', () => {
  type Out = { conventions: { rule: string; evidence_path: string; evidence_lines: string | null }[] };

  it('defaults to accepted conventions, with evidence_lines as "start-end" or null', async () => {
    const { client } = await setup();
    const r = await callTool(client, 'get_conventions', { repo: REPO });
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as Out).conventions).toEqual([
      { rule: 'Use zod at boundaries', evidence_path: 'src/api.ts', evidence_lines: '3-9' },
      { rule: 'No default exports', evidence_path: 'src/index.ts', evidence_lines: null },
    ]);
    z.object(schemas.getConventionsOutput).parse(r.structuredContent);
  });

  it('filters by status and supports all', async () => {
    const { client } = await setup();
    const rules = async (status: string) =>
      ((await callTool(client, 'get_conventions', { repo: REPO, status })).structuredContent as Out).conventions.map(
        (c) => c.rule,
      );
    expect(await rules('pending')).toEqual(['Prefer pnpm']);
    expect(await rules('rejected')).toEqual(['Tabs not spaces']);
    expect(await rules('all')).toHaveLength(4);
  });

  it('an empty result is a success with [] and a hint to run a conventions scan', async () => {
    const { client } = await setup();
    const r = await callTool(client, 'get_conventions', { repo: 'acme/other' });
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as Out).conventions).toEqual([]);
    expect(text(r)).toMatch(/conventions scan/i);
  });

  it('repo not imported: isError with import hint', async () => {
    const { client } = await setup();
    const r = await callTool(client, 'get_conventions', { repo: 'nobody/none' });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/import/i);
  });
});

describe('get_blast_radius (FR-042 to FR-044)', () => {
  const args = { repo: REPO, pr_number: 3 };
  const blastCalls = (fake: FakeApi) => fake.calls.filter((c) => c.path.endsWith('/blast'));

  it('resolves repo + PR to a pull id, calls GET /pulls/:id/blast once and returns the body unchanged', async () => {
    const { client, fake } = await setup();
    const r = await callTool(client, 'get_blast_radius', args);

    expect(r.isError).toBeFalsy();
    expect(blastCalls(fake).map((c) => `${c.method} ${c.path}`)).toEqual([`GET /pulls/${PULL_ID}/blast`]);
    // Deep equality with the route body: nothing dropped (counts, limits, per-symbol extras) or renamed.
    expect(r.structuredContent).toEqual(blastBody());
    expect((r.structuredContent as { counts: unknown }).counts).toEqual({ symbols: 1, callers: 2, endpoints: 1, crons: 1 });
    expect(JSON.parse(text(r))).toEqual(blastBody());
    z.object(schemas.getBlastRadiusOutput).parse(r.structuredContent);
  });

  it('passes a degraded body through with its reason', async () => {
    const { client, fake } = await setup();
    const body = { ...blastBody(), degraded: true, reason: 'index_partial' };
    fake.state.blast[PULL_ID] = body;
    const r = await callTool(client, 'get_blast_radius', args);

    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual(body);
    expect(r.structuredContent).toMatchObject({ degraded: true, reason: 'index_partial' });
  });

  it('passes a degraded body with a reason the MCP does not know (a future API reason) through unchanged', async () => {
    const { client, fake } = await setup();
    const body = { ...blastBody(), degraded: true, reason: 'some_future_reason' };
    fake.state.blast[PULL_ID] = body;
    const r = await callTool(client, 'get_blast_radius', args);

    // The API may add reasons; the thin client must not turn that into an error or drop the field.
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual(body);
    expect(r.structuredContent).toMatchObject({ degraded: true, reason: 'some_future_reason' });
    expect(JSON.parse(text(r))).toEqual(body);
    z.object(schemas.getBlastRadiusOutput).parse(r.structuredContent);
  });

  it('accepts a healthy body that has no degraded or reason key (and keeps them absent)', async () => {
    const { client, fake } = await setup();
    const { counts, limits, ...legacy } = blastBody();
    void counts;
    void limits;
    fake.state.blast[PULL_ID] = legacy;
    const r = await callTool(client, 'get_blast_radius', args);

    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual(legacy);
    expect(r.structuredContent).not.toHaveProperty('degraded');
    expect(r.structuredContent).not.toHaveProperty('reason');
  });

  it('keeps per-caller endpoints/crons through the API and output validation, and leaves them absent on callers without facts', async () => {
    const { client, fake } = await setup();
    const body = blastBody();
    const downstream = body.downstream as Array<Record<string, unknown>>;
    downstream[0]!.callers = [
      { name: 'login', file: 'src/auth/login.ts', line: 42, rank: 0.8, endpoints: ['GET /me', 'POST /login'], crons: ['nightly-token-sweep'] },
      { name: 'refresh', file: 'src/auth/refresh.ts', line: 7, endpoints: ['POST /refresh'] },
      { name: 'helper', file: 'src/auth/helper.ts', line: 3 },
    ];
    body.counts = { symbols: 1, callers: 3, endpoints: 3, crons: 1 };
    fake.state.blast[PULL_ID] = body;

    const r = await callTool(client, 'get_blast_radius', args);

    expect(r.isError).toBeFalsy();
    // Nothing stripped by the local zod schemas: deep equality with what the route returned.
    expect(r.structuredContent).toEqual(body);
    expect(JSON.parse(text(r))).toEqual(body);
    z.object(schemas.getBlastRadiusOutput).parse(r.structuredContent);
    const callers = (r.structuredContent as { downstream: Array<{ callers: Array<Record<string, unknown>> }> }).downstream[0]!
      .callers;
    expect(callers[0]).toMatchObject({ endpoints: ['GET /me', 'POST /login'], crons: ['nightly-token-sweep'] });
    expect(callers[1]).toHaveProperty('endpoints', ['POST /refresh']);
    expect(callers[1]).not.toHaveProperty('crons');
    expect(callers[2]).not.toHaveProperty('endpoints');
    expect(callers[2]).not.toHaveProperty('crons');
  });

  it('unknown repo: isError naming the repo and the import step, without a /blast call', async () => {
    const { client, fake } = await setup();
    const r = await callTool(client, 'get_blast_radius', { repo: 'nobody/none', pr_number: 3 });

    expect(r.isError).toBe(true);
    expect(text(r)).toContain('nobody/none');
    expect(text(r)).toMatch(/import/i);
    expect(r.structuredContent).toBeUndefined();
    expect(blastCalls(fake)).toHaveLength(0);
  });

  it('unknown or unsynced PR: isError naming the PR and the sync step, without a /blast call', async () => {
    const { client, fake } = await setup();
    for (const pr_number of [99, 4]) {
      const r = await callTool(client, 'get_blast_radius', { repo: REPO, pr_number });
      expect(r.isError, `PR ${pr_number}`).toBe(true);
      expect(text(r), `PR ${pr_number}`).toContain(`PR #${pr_number}`);
      expect(text(r), `PR ${pr_number}`).toContain(REPO);
      expect(text(r), `PR ${pr_number}`).toMatch(/sync/i);
    }
    expect(blastCalls(fake)).toHaveLength(0);
  });

  it('a 404 from the /blast route maps to the not-found message, not a raw HTTP error', async () => {
    const { client, fake } = await setup();
    delete fake.state.blast[PULL_ID];
    const r = await callTool(client, 'get_blast_radius', args);

    expect(r.isError).toBe(true);
    expect(blastCalls(fake)).toHaveLength(1);
    expect(text(r)).toBe(
      'PR #3 of owner/name was not found by DevDigest. Open the repo in DevDigest so its PRs sync, then retry.',
    );
    expect(text(r)).not.toMatch(/HTTP 404/);
  });

  it('a non-404 failure (500) keeps the generic API error text', async () => {
    const { client, fake } = await setup();
    fake.faults.override = (c) => (c.path.endsWith('/blast') ? new Response('boom', { status: 500 }) : undefined);
    const r = await callTool(client, 'get_blast_radius', args);

    expect(r.isError).toBe(true);
    expect(text(r)).toContain('HTTP 500');
    expect(text(r)).not.toMatch(/was not found by DevDigest/);
  });

  it('a malformed body is isError "Unexpected response" naming the route, without echoing the raw body', async () => {
    const { client, fake } = await setup();
    fake.state.blast[PULL_ID] = { summary: 'RAW-BODY-MARKER', downstream: 'not-an-array' };
    const r = await callTool(client, 'get_blast_radius', args);

    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/Unexpected response/);
    expect(text(r)).toContain(`GET /pulls/${PULL_ID}/blast`);
    expect(text(r)).not.toContain('RAW-BODY-MARKER');
    expect(r.structuredContent).toBeUndefined();
  });

  it('unreachable API: isError naming the API URL', async () => {
    const { client, fake } = await setup();
    fake.faults.unreachable = true;
    const r = await callTool(client, 'get_blast_radius', args);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain(FAKE_BASE_URL);
  });

  it('is listed read-only with its title, and a description of at most 2 sentences that starts with when to call it', async () => {
    const { client } = await setup();
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'get_blast_radius');

    expect(tool?.title).toBe('Get blast radius of a PR');
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(tool?.annotations?.destructiveHint).not.toBe(true);
    expect(tool?.description).toMatch(/^Call (when|after|first)\b/);
    expect((tool?.description?.match(/[.!?](\s|$)/g) ?? []).length).toBeLessThanOrEqual(2);
    expect(tool?.outputSchema).toBeDefined();
  });
});

describe('API failure mapping across tools (FR-027, FR-031)', () => {
  it('unreachable API: every tool returns isError naming the API URL and ./scripts/dev.sh', async () => {
    const { client, fake } = await setup();
    fake.faults.unreachable = true;
    const calls: [string, Record<string, unknown>][] = [
      ['list_agents', {}],
      ['run_agent_on_pr', { repo: REPO, pr_number: 3, agent: 'Security Reviewer' }],
      ['get_findings', { repo: REPO, pr_number: 3 }],
      ['get_conventions', { repo: REPO }],
    ];
    for (const [name, a] of calls) {
      const r = await callTool(client, name, a);
      expect(r.isError, name).toBe(true);
      expect(text(r), name).toContain(FAKE_BASE_URL);
      expect(text(r), name).toContain('./scripts/dev.sh');
    }
  });

  it('a malformed API body: isError with route and status, never the raw body', async () => {
    const { client, fake } = await setup();
    fake.faults.badShape = true;
    const r = await callTool(client, 'list_agents');
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('GET /agents');
    expect(text(r)).toContain('200');
    expect(text(r)).not.toContain('RAW-BODY-MARKER');
  });

  it('another non-2xx status surfaces route, status and the envelope message', async () => {
    const { client, fake } = await setup();
    fake.faults.override = () =>
      new Response(JSON.stringify({ error: { code: 'internal_error', message: 'database exploded', details: null } }), {
        status: 500,
      });
    const r = await callTool(client, 'list_agents');
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('GET /agents');
    expect(text(r)).toContain('500');
    expect(text(r)).toContain('database exploded');
  });
});
