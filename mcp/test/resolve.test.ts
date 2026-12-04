import { describe, expect, it } from 'vitest';
import { DevDigestApi } from '../src/api.js';
import { ToolFailure } from '../src/errors.js';
import { resolveAgent, resolvePull, resolveRepo } from '../src/resolve.js';
import { createFakeApi, FAKE_BASE_URL, PULL_ID, REPO_ID } from './helpers/fake-api.js';

function setup() {
  const fake = createFakeApi();
  return { fake, api: new DevDigestApi(FAKE_BASE_URL, fake.fetch) };
}

async function failureText(p: Promise<unknown>): Promise<string> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ToolFailure);
  return (err as ToolFailure).message;
}

describe('resolveRepo / resolvePull (FR-009, FR-028, FR-029)', () => {
  it('finds the repo by full_name case-insensitively, then the PR by number, in the documented call order', async () => {
    const { fake, api } = setup();
    const r = await resolvePull(api, 'OWNER/Name', 3);
    expect(r).toEqual({ repoId: REPO_ID, pullId: PULL_ID, fullName: 'owner/name' });
    expect(fake.keys()).toEqual(['GET /repos', `GET /repos/${REPO_ID}/pulls`]);
  });

  it('unknown repo: hint to import it, listing at most 10 imported full_names', async () => {
    const { fake, api } = setup();
    fake.state.repos = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, full_name: `org/repo${i}` }));
    const t = await failureText(resolveRepo(api, 'nobody/none'));
    expect(t).toMatch(/import/i);
    expect(t).toContain('org/repo0');
    expect(t).toContain('org/repo9');
    expect(t).not.toContain('org/repo10');
    expect(fake.keys()).toEqual(['GET /repos']);
  });

  it('PR number absent from the repo: hint to open the repo so PRs sync; no review call', async () => {
    const { api } = setup();
    const t = await failureText(resolvePull(api, 'owner/name', 999));
    expect(t).toContain('#999');
    expect(t).toMatch(/open the repo in DevDigest/i);
    expect(t).toMatch(/token/i);
  });

  it('PR present but with id null gives the same sync hint', async () => {
    const { api } = setup();
    const t = await failureText(resolvePull(api, 'owner/name', 4));
    expect(t).toMatch(/open the repo in DevDigest/i);
  });

  it('an unknown repo stops resolvePull before the pulls call', async () => {
    const { fake, api } = setup();
    await failureText(resolvePull(api, 'nobody/none', 3));
    expect(fake.calls.some((c) => c.path.endsWith('/pulls'))).toBe(false);
  });
});

describe('resolveAgent (FR-010 to FR-012)', () => {
  const agents = createFakeApi().state.agents.map((a) => ({
    id: String(a.id),
    name: String(a.name),
    description: String(a.description),
    enabled: Boolean(a.enabled),
    model: String(a.model),
  }));

  it('matches by exact id', () => {
    expect(resolveAgent(agents, 'a-sec').name).toBe('Security Reviewer');
  });

  it('matches the name case-insensitively after trimming', () => {
    expect(resolveAgent(agents, '  security REVIEWER ').id).toBe('a-sec');
  });

  it('does not fuzzy-match', () => {
    expect(() => resolveAgent(agents, 'security')).toThrow(ToolFailure);
  });

  it('unknown agent: error lists every valid agent name', () => {
    let msg = '';
    try {
      resolveAgent(agents, 'Typo Reviewer');
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain('Typo Reviewer');
    for (const a of agents) expect(msg).toContain(a.name);
  });

  it('disabled agent is refused by name and id; the error names it and lists only enabled agents', () => {
    for (const input of ['API Contract Reviewer', 'a-api']) {
      let msg = '';
      try {
        resolveAgent(agents, input);
      } catch (e) {
        msg = (e as Error).message;
      }
      const [disabledPart, enabledPart] = msg.split('Enabled agents:');
      expect(disabledPart).toContain('API Contract Reviewer');
      expect(msg).toMatch(/disabled/i);
      expect(enabledPart).toContain('Security Reviewer');
      expect(enabledPart).toContain('General Reviewer');
      expect(enabledPart).not.toContain('API Contract Reviewer');
    }
  });
});
