import { afterEach, describe, expect, it } from 'vitest';
import { createFakeApi, REPO_ID, PULL_ID } from './helpers/fake-api.js';
import { callTool, connect } from './helpers/mcp-client.js';

type Reviews = {
  reviews: { run_id: string; agent_name: string; findings: Record<string, string>[] }[];
};

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((c) => c()));
});

describe('acceptance: "review PR #3 in owner/name with Security Reviewer, any critical findings?"', () => {
  it('list_agents -> run_agent_on_pr -> get_findings returns the fake CRITICAL finding verbatim', async () => {
    const fake = createFakeApi();
    const { client, close } = await connect(fake);
    closers.push(close);
    const repo = 'owner/name';

    // 1. the model learns the exact agent name
    const agents = await callTool(client, 'list_agents');
    const names = (agents.structuredContent as { agents: { name: string }[] }).agents.map((a) => a.name);
    expect(names).toContain('Security Reviewer');

    // 2. it runs the agent (fake API: POST review -> runs running, then done), watching progress
    const progress: { progress: number; message?: string }[] = [];
    const run = await callTool(
      client,
      'run_agent_on_pr',
      { repo, pr_number: 3, agent: 'security reviewer' },
      { onprogress: (p) => progress.push(p) },
    );
    expect(run.isError).toBeFalsy();
    const done = run.structuredContent as {
      run_id: string;
      status: string;
      counts: { critical: number };
    };
    expect(done.status).toBe('done');

    const fakeCriticals = fake.state.startFindings.filter((f) => f.severity === 'CRITICAL' && !f.dismissed_at);
    const fakeDismissed = fake.state.startFindings.filter((f) => f.severity === 'CRITICAL' && f.dismissed_at);
    expect(fakeCriticals).toHaveLength(1);
    expect(fakeDismissed).toHaveLength(1); // the fixture really has a dismissed CRITICAL to exclude
    expect(done.counts.critical).toBe(fakeCriticals.length);

    expect(progress.length).toBeGreaterThanOrEqual(1);
    expect(progress[0]?.message).toContain('Security Reviewer');
    expect(progress[0]?.message).toMatch(/\d+s elapsed/);

    // 3. it reads the findings of that run
    const found = await callTool(client, 'get_findings', { repo, pr_number: 3, run_id: done.run_id });
    expect(found.isError).toBeFalsy();
    const { reviews } = found.structuredContent as Reviews;
    expect(reviews).toHaveLength(1);
    expect(reviews[0]?.run_id).toBe(done.run_id);

    const critical = reviews[0]!.findings.filter((f) => f.severity === 'CRITICAL');
    expect(critical).toHaveLength(fakeCriticals.length);
    const src = fakeCriticals[0]!;
    expect(critical[0]).toEqual({
      severity: 'CRITICAL',
      title: src.title,
      file: src.file,
      lines: `${src.start_line}-${src.end_line}`,
      rationale: src.rationale,
    });
    expect(JSON.stringify(found)).not.toContain(fakeDismissed[0]!.title);

    // call log: the documented routes, in order, nothing else
    const keys = fake.keys();
    const ordered = [
      'GET /agents', // list_agents
      'GET /agents', // run_agent_on_pr
      'GET /repos',
      `GET /repos/${REPO_ID}/pulls`,
      `POST /pulls/${PULL_ID}/review`,
      `GET /pulls/${PULL_ID}/runs`,
      `GET /pulls/${PULL_ID}/reviews`,
    ];
    let from = 0;
    for (const k of ordered) {
      const at = keys.indexOf(k, from);
      expect(at, `${k} after position ${from} in ${JSON.stringify(keys)}`).toBeGreaterThanOrEqual(from);
      from = at + 1;
    }
    expect(fake.count('GET', /\/runs$/)).toBeGreaterThanOrEqual(2); // running, then done
    expect(fake.count('POST', /\/review$/)).toBe(1);
    expect(fake.count('POST', /\/cancel$/)).toBe(0);

    const allowed = [
      /^GET \/agents$/,
      /^GET \/repos$/,
      /^GET \/repos\/[^/]+\/pulls$/,
      /^POST \/pulls\/[^/]+\/review$/,
      /^GET \/pulls\/[^/]+\/runs$/,
      /^POST \/runs\/[^/]+\/cancel$/,
      /^GET \/pulls\/[^/]+\/reviews$/,
      /^GET \/repos\/[^/]+\/conventions$/,
    ];
    for (const k of keys) expect(allowed.some((re) => re.test(k)), k).toBe(true);
  });
});
