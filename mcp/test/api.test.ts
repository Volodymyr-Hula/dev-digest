import { describe, expect, it } from 'vitest';
import { DEFAULT_API_URL, DevDigestApi, DevDigestApiError, resolveApiUrl } from '../src/api.js';
import { createFakeApi, FAKE_BASE_URL, PULL_ID, REPO_ID } from './helpers/fake-api.js';

function setup() {
  const fake = createFakeApi();
  return { fake, api: new DevDigestApi(FAKE_BASE_URL, fake.fetch) };
}

async function failure(p: Promise<unknown>): Promise<DevDigestApiError> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(DevDigestApiError);
  return err as DevDigestApiError;
}

describe('resolveApiUrl (FR-034)', () => {
  it('defaults to the loopback API and strips trailing slashes', () => {
    expect(resolveApiUrl()).toBe('http://127.0.0.1:13001');
    expect(resolveApiUrl('   ')).toBe(DEFAULT_API_URL);
    expect(resolveApiUrl('http://localhost:9999///')).toBe('http://localhost:9999');
  });

  it('accepts only loopback hosts over http(s)', () => {
    expect(resolveApiUrl('http://127.0.0.1:1')).toBe('http://127.0.0.1:1');
    expect(resolveApiUrl('http://localhost:1')).toBe('http://localhost:1');
    expect(resolveApiUrl('http://[::1]:1')).toBe('http://[::1]:1');
    expect(resolveApiUrl('https://localhost')).toBe('https://localhost');
  });

  it('rejects remote hosts, lookalikes, non-http schemes and garbage with the reason', () => {
    expect(() => resolveApiUrl('http://example.com')).toThrow(/example\.com/);
    expect(() => resolveApiUrl('http://127.0.0.1.evil.com')).toThrow(/host/);
    expect(() => resolveApiUrl('http://0.0.0.0:13001')).toThrow(/host/);
    expect(() => resolveApiUrl('ftp://127.0.0.1')).toThrow(/http/);
    expect(() => resolveApiUrl('not a url')).toThrow(/not a valid URL/);
  });
});

describe('DevDigestApi routes (FR-033)', () => {
  it('calls exactly the documented method + path for each operation, and parses the result', async () => {
    const { fake, api } = setup();

    expect(await api.listAgents()).toHaveLength(4);
    expect(await api.listRepos()).toHaveLength(2);
    expect(await api.listPulls(REPO_ID)).toHaveLength(3);
    const started = await api.startReview(PULL_ID, 'a-sec');
    expect(started.runs).toHaveLength(1);
    expect(await api.listRuns(PULL_ID)).not.toHaveLength(0);
    expect(await api.listReviews(PULL_ID)).not.toHaveLength(0);
    expect((await api.listConventions(REPO_ID)).map((c) => c.rule)).toContain('Use zod at boundaries');
    await api.cancelRun('run-x');
    expect((await api.getBlastRadius(PULL_ID)).counts).toEqual({ symbols: 1, callers: 2, endpoints: 1, crons: 1 });

    expect(fake.keys()).toEqual([
      'GET /agents',
      'GET /repos',
      `GET /repos/${REPO_ID}/pulls`,
      `POST /pulls/${PULL_ID}/review`,
      `GET /pulls/${PULL_ID}/runs`,
      `GET /pulls/${PULL_ID}/reviews`,
      `GET /repos/${REPO_ID}/conventions`,
      'POST /runs/run-x/cancel',
      `GET /pulls/${PULL_ID}/blast`,
    ]);
  });

  it('starts a review with a JSON body of exactly { agentId } (never all)', async () => {
    const { fake, api } = setup();
    await api.startReview(PULL_ID, 'a-sec');
    expect(fake.calls[0]?.body).toEqual({ agentId: 'a-sec' });
  });

  it('refuses a route outside the allow-list without sending a request', async () => {
    const { fake, api } = setup();
    const raw = api as unknown as { request: (m: string, p: string, s: unknown, o: object) => Promise<unknown> };
    await expect(raw.request('GET', '/settings', { safeParse: () => ({ success: true }) }, {})).rejects.toThrow(
      /allow-list/,
    );
    await expect(raw.request('DELETE', '/agents', { safeParse: () => ({ success: true }) }, {})).rejects.toThrow(
      /allow-list/,
    );
    expect(fake.calls).toHaveLength(0);
  });

  it('allows only GET on /pulls/:id/blast (no write, no nested path)', async () => {
    const { fake, api } = setup();
    const raw = api as unknown as { request: (m: string, p: string, s: unknown, o: object) => Promise<unknown> };
    const schema = { safeParse: () => ({ success: true }) };
    await expect(raw.request('POST', `/pulls/${PULL_ID}/blast`, schema, {})).rejects.toThrow(/allow-list/);
    await expect(raw.request('GET', `/pulls/${PULL_ID}/blast/extra`, schema, {})).rejects.toThrow(/allow-list/);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('DevDigestApi response parsing', () => {
  it('keeps only the narrow agent fields: system_prompt never reaches callers', async () => {
    const { api } = setup();
    const agents = await api.listAgents();
    for (const a of agents) {
      expect(Object.keys(a).sort()).toEqual(['description', 'enabled', 'id', 'model', 'name']);
    }
    expect(JSON.stringify(agents)).not.toContain('SECRET-SYSTEM-PROMPT');
  });

  it('a 200 with the wrong shape is bad_response naming the route and field, without the raw body', async () => {
    const { fake, api } = setup();
    fake.faults.badShape = true;
    const err = await failure(api.listAgents());
    expect(err.kind).toBe('bad_response');
    expect(err.route).toBe('GET /agents');
    expect(err.message).not.toContain('RAW-BODY-MARKER');
  });

  it('a 200 that is not JSON is bad_response', async () => {
    const { fake, api } = setup();
    fake.faults.override = () => new Response('<html>oops</html>', { status: 200 });
    const err = await failure(api.listAgents());
    expect(err.kind).toBe('bad_response');
    expect(err.message).not.toContain('<html>');
  });
});

describe('DevDigestApi errors', () => {
  it('maps a rejected fetch to kind unreachable with the route', async () => {
    const { fake, api } = setup();
    fake.faults.unreachable = true;
    const err = await failure(api.listRepos());
    expect(err).toMatchObject({ kind: 'unreachable', route: 'GET /repos' });
  });

  it('turns the { error: { code, message } } envelope into kind http with status, code and message', async () => {
    const { api } = setup();
    const err = await failure(api.listPulls('no-such-repo'));
    expect(err).toMatchObject({
      kind: 'http',
      status: 404,
      code: 'not_found',
      message: 'Repo not found',
      route: 'GET /repos/no-such-repo/pulls',
    });
  });

  it('maps 429 by status even when the body is not an envelope', async () => {
    const { fake, api } = setup();
    fake.faults.status429 = true;
    const err = await failure(api.startReview(PULL_ID, 'a-sec'));
    expect(err).toMatchObject({ kind: 'http', status: 429 });
    expect(err.code).toBeUndefined();
  });

  it('never echoes a non-JSON error body', async () => {
    const { fake, api } = setup();
    fake.faults.override = () => new Response('<pre>stack trace SECRET-TRACE</pre>', { status: 500 });
    const err = await failure(api.listAgents());
    expect(err).toMatchObject({ kind: 'http', status: 500 });
    expect(err.message).not.toContain('SECRET-TRACE');
  });

  it('a caller abort is not reported as unreachable', async () => {
    const { fake, api } = setup();
    const ctrl = new AbortController();
    ctrl.abort();
    const err = await api.listAgents(ctrl.signal).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(err).toBeDefined();
    expect(err).not.toBeInstanceOf(DevDigestApiError);
    expect(fake.calls.filter((c) => c.method === 'GET')).toHaveLength(0);
  });
});
