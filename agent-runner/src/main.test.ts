import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Review, StructuredResult } from '@devdigest/shared';
import { CiResultArtifact } from '@devdigest/shared';
import { main } from './main.js';

/**
 * Hermetic tests for the CLI `main(env)`. Only I/O boundaries are replaced: the model provider
 * class (`OpenRouterProvider`, which `main` builds itself), GitHub (`fetch`), and the clock. The
 * file system is a real temp dir; the `node:fs` spies only pass through, to observe reads.
 * `index.ts` is never imported: it runs on import.
 */

const model = vi.hoisted(() => ({
  apiKeys: [] as string[],
  requests: [] as { model: string; messages: { role: string; content: string }[] }[],
  answer: null as unknown,
  failure: null as Error | null,
}));

vi.mock('@devdigest/reviewer-core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@devdigest/reviewer-core')>()),
  OpenRouterProvider: class {
    id = 'openrouter' as const;
    constructor(apiKey: string) {
      model.apiKeys.push(apiKey);
    }
    async completeStructured<T>(req: {
      model: string;
      messages: { role: string; content: string }[];
    }): Promise<StructuredResult<T>> {
      model.requests.push({ model: req.model, messages: req.messages });
      if (model.failure) throw model.failure;
      return {
        data: model.answer as T,
        model: req.model,
        tokensIn: 100,
        tokensOut: 50,
        costUsd: 0.001,
        raw: '{}',
        attempts: 1,
      };
    }
  },
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    readFileSync: vi.fn(actual.readFileSync),
    readdirSync: vi.fn(actual.readdirSync),
  };
});

const API_KEY = 'sk-or-v1-SENTINEL-model-key';
const GITHUB_TOKEN = 'ghs_SENTINEL_github_token';

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -9,3 +9,4 @@
 host: 'localhost',
+apiKey: 'literal',
 port: 3000,
 timeout: 30,
`;

const CRITICAL_REVIEW: Review = {
  verdict: 'approve',
  summary: 's',
  score: 90,
  findings: [
    {
      id: 'f1',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded key',
      file: 'src/config.ts',
      start_line: 10,
      end_line: 10,
      rationale: 'literal key in source',
      confidence: 0.9,
      kind: 'finding',
    },
  ],
};

const CLEAN_REVIEW: Review = { verdict: 'approve', summary: 's', score: 100, findings: [] };

const manifestYaml = (name: string, systemPrompt: string, modelId: string) => `
name: "${name}"
provider: "openrouter"
model: "${modelId}"
system_prompt: "${systemPrompt}"
skills: []
strategy: "single-pass"
ci_fail_on: "critical"
`;

describe('main (agent-runner CLI)', () => {
  let root: string;
  let resultPath: string;
  let output: string[];
  let requests: { url: string; method: string; body: string }[];
  let githubResponse: (method: string) => Response;

  /** The environment the generated workflow gives the runner step. */
  function workflowEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    return {
      OPENROUTER_API_KEY: API_KEY,
      GITHUB_TOKEN,
      GITHUB_REPOSITORY: 'acme/widgets',
      PR_NUMBER: '42',
      DEVDIGEST_AGENT_SLUG: 'security-reviewer',
      DEVDIGEST_POST_AS: 'github_review',
      DEVDIGEST_HEAD_SHA: 'b'.repeat(40),
      DEVDIGEST_RESULT_PATH: resultPath,
      GITHUB_RUN_ID: '7001',
      GITHUB_RUN_ATTEMPT: '2',
      ...overrides,
    };
  }

  const posts = () => requests.filter((r) => r.method === 'POST');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));

    root = mkdtempSync(path.join(tmpdir(), 'devdigest-runner-main-'));
    const agents = path.join(root, '.devdigest', 'agents');
    mkdirSync(agents, { recursive: true });
    writeFileSync(
      path.join(agents, 'security-reviewer.yaml'),
      manifestYaml('Security Reviewer', 'Look for security problems.', 'vendor/security-model'),
    );
    resultPath = path.join(root, 'devdigest-result.json');
    // The workflow runs the bundle from the repository root and sets no DEVDIGEST_DIR.
    vi.spyOn(process, 'cwd').mockReturnValue(root);

    output = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        output.push(args.map(String).join(' '));
      });
    }

    requests = [];
    githubResponse = (method) => new Response(method === 'GET' ? DIFF : '{}', { status: 200 });
    vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      requests.push({ url: String(input), method, body: String(init?.body ?? '') });
      return githubResponse(method);
    });

    model.apiKeys.length = 0;
    model.requests.length = 0;
    model.answer = CRITICAL_REVIEW;
    model.failure = null;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ['absent', undefined],
    ['empty (what Actions expands a secret to on a Dependabot or fork run)', ''],
    ['whitespace only', ' \n\t  '],
  ])(
    'AC-047 / EC-03: OPENROUTER_API_KEY %s fails naming the secret before anything is read or fetched',
    async (_label, value) => {
      vi.mocked(readFileSync).mockClear();
      vi.mocked(readdirSync).mockClear();

      const code = await main(workflowEnv({ OPENROUTER_API_KEY: value }));

      // The job must fail: a green check without a review would let the PR through.
      expect(code).toBe(1);
      // The log names the secret the repository owner has to add.
      expect(output.join('\n')).toContain('OPENROUTER_API_KEY');
      // Nothing of the repository (manifest, skills, event payload) is read first.
      expect(readFileSync).not.toHaveBeenCalled();
      expect(readdirSync).not.toHaveBeenCalled();
      // Nothing is requested from GitHub or the model.
      expect(requests).toHaveLength(0);
      expect(model.requests).toHaveLength(0);
      // Without a review there is no result to upload.
      expect(existsSync(resultPath)).toBe(false);
    },
  );

  it('AC-050 / AC-054: reviews with the manifest the slug names, writes the result and returns 1 when the gate fails', async () => {
    writeFileSync(
      path.join(root, '.devdigest', 'agents', 'style-reviewer.yaml'),
      manifestYaml('Style Reviewer', 'Look for style problems.', 'vendor/style-model'),
    );

    const code = await main(workflowEnv());

    // A CRITICAL finding meets ci_fail_on: critical, so the job ends as failed.
    expect(code).toBe(1);
    // Only the named agent is run: its model and its prompt, not the other manifest's.
    expect(model.requests.map((r) => r.model)).toEqual(['vendor/security-model']);
    const system = model.requests[0]!.messages.find((m) => m.role === 'system')!.content;
    expect(system).toContain('Look for security problems.');
    expect(system).not.toContain('Look for style problems.');
    // The provider authenticates with the key the environment holds.
    expect(model.apiKeys).toEqual([API_KEY]);
    // The result goes to DEVDIGEST_RESULT_PATH and carries this agent and run.
    const written = CiResultArtifact.parse(JSON.parse(readFileSync(resultPath, 'utf8') as string));
    expect(written).toMatchObject({
      agent_slug: 'security-reviewer',
      repo: 'acme/widgets',
      pr_number: 42,
      head_sha: 'b'.repeat(40),
      workflow_run_id: 7001,
      run_attempt: 2,
      verdict: 'request_changes',
    });
  });

  it('AC-055: returns 0 when no finding is at or above the gate', async () => {
    model.answer = CLEAN_REVIEW;

    const code = await main(workflowEnv({ DEVDIGEST_AGENT_SLUG: undefined }));

    // Nothing blocks, so the job succeeds.
    expect(code).toBe(0);
    // Control for the "nothing is read" case above: a real run is visible to these two spies.
    expect(readFileSync).toHaveBeenCalled();
    expect(readdirSync).toHaveBeenCalled();
    // The successful run still leaves a result for the studio to sync.
    expect(existsSync(resultPath)).toBe(true);
  });

  it.each([
    ['github_review', ['https://api.github.com/repos/acme/widgets/pulls/42/reviews']],
    ['pr_comment', ['https://api.github.com/repos/acme/widgets/issues/42/comments']],
    ['none', []],
  ])('AC-053: DEVDIGEST_POST_AS=%s publishes in that way only', async (mode, expected) => {
    const code = await main(workflowEnv({ DEVDIGEST_POST_AS: mode }));

    // The publishing mode chosen at export decides which GitHub endpoint is written to, if any.
    expect(posts().map((p) => p.url)).toEqual(expected);
    // The mode changes where the review goes, never whether the gate fails the job.
    expect(code).toBe(1);
  });

  it('AC-058: a failing model call returns 1, publishes nothing and writes no result', async () => {
    model.failure = new Error('upstream model unavailable');

    const code = await main(workflowEnv());

    // An incomplete review fails the job.
    expect(code).toBe(1);
    // No review or comment reaches the PR.
    expect(posts()).toHaveLength(0);
    // No result file that the workflow could upload as if the review had run.
    expect(existsSync(resultPath)).toBe(false);
    // The log says why the job failed.
    expect(output.join('\n')).toContain('upstream model unavailable');
  });

  it('NFR-01: a provider error that echoes the key and the token is logged without them', async () => {
    model.failure = new Error(`401 Incorrect API key provided: ${API_KEY} (token ${GITHUB_TOKEN})`);

    // A secret pasted with a trailing newline must still be recognised in the echoed text.
    const code = await main(
      workflowEnv({ OPENROUTER_API_KEY: `${API_KEY}\n`, GITHUB_TOKEN: `${GITHUB_TOKEN}\n` }),
    );

    // The failure is reported ...
    expect(code).toBe(1);
    expect(output.join('\n')).toContain('Incorrect API key provided');
    // ... but neither secret value reaches the console.
    expect(output.join('\n')).not.toContain(API_KEY);
    expect(output.join('\n')).not.toContain(GITHUB_TOKEN);
  });

  it.each([
    ['reading the diff', 'GET', false],
    ['publishing the review', 'POST', true],
  ])(
    'NFR-01: a GitHub error while %s that echoes the secrets leaks them neither to the log nor to the result',
    async (_label, failingMethod, resultExpected) => {
      githubResponse = (method) =>
        method === failingMethod
          ? new Response(`Bad credentials: ${GITHUB_TOKEN} ${API_KEY}`, { status: 401 })
          : new Response(method === 'GET' ? DIFF : '{}', { status: 200 });

      const code = await main(workflowEnv());

      // The job fails and the log shows GitHub's answer ...
      expect(code).toBe(1);
      expect(output.join('\n')).toContain('Bad credentials');
      // ... with both secret values removed.
      expect(output.join('\n')).not.toContain(API_KEY);
      expect(output.join('\n')).not.toContain(GITHUB_TOKEN);
      // A result exists only when the review itself completed, and it holds no secret.
      expect(existsSync(resultPath)).toBe(resultExpected);
      const written = resultExpected ? (readFileSync(resultPath, 'utf8') as string) : '';
      expect(written).not.toContain(API_KEY);
      expect(written).not.toContain(GITHUB_TOKEN);
    },
  );

  it.each(['github_review', 'pr_comment'])(
    'NFR-01: the body posted to GitHub as %s contains neither the model key nor GITHUB_TOKEN',
    async (mode) => {
      await main(workflowEnv({ DEVDIGEST_POST_AS: mode }));

      const [posted] = posts();
      // Control: what is inspected is the published review, with its finding.
      expect(posted!.body).toContain('Hardcoded key');
      // A PR comment is readable by everyone who sees the PR, so no secret value may be in it.
      expect(posted!.body).not.toContain(API_KEY);
      expect(posted!.body).not.toContain(GITHUB_TOKEN);
    },
  );

  it('NFR-01: a successful run prints and writes neither secret', async () => {
    await main(workflowEnv());

    const written = readFileSync(resultPath, 'utf8') as string;
    // The log of a normal run holds no secret value.
    expect(output.join('\n')).not.toContain(API_KEY);
    expect(output.join('\n')).not.toContain(GITHUB_TOKEN);
    // The uploaded result holds no secret value.
    expect(written).not.toContain(API_KEY);
    expect(written).not.toContain(GITHUB_TOKEN);
  });
});
