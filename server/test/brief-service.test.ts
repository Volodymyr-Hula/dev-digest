import { describe, it, expect } from 'vitest';
import type {
  BlastRadius,
  FeatureModelChoice,
  PrBrief,
  PrBriefGenerated,
  PrIntent,
  Provider,
  SmartDiff,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { PrBrief as PrBriefSchema } from '@devdigest/shared';
import { BriefService } from '../src/modules/brief/service.js';
import type { BriefRepository, PullRow, RepoRow } from '../src/modules/brief/repository.js';
import type { BriefLogger, BriefServiceDeps, BriefSpecDoc } from '../src/modules/brief/types.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { approxHead, approxTokens } from '../src/adapters/tokenizer/index.js';
import { AppError, ConfigError, ExternalServiceError, NotFoundError } from '../src/platform/errors.js';

/**
 * BriefService with an in-memory repository, fake read ports and MockLLMProvider
 * (`structuredBySchema.PrBriefGenerated`). Spec: specs/pr-brief.md AC-015, AC-018,
 * AC-019, AC-041, AC-044, AC-047, AC-050, AC-051, AC-055, AC-056, AC-062, AC-064..AC-066,
 * NFR-01, NFR-07, EC-01, EC-03, EC-04, EC-05, EC-15, EC-17.
 */

const WS = 'ws-1';
const HEAD = 'a1b2c3d4e5f6a7b8';
const TITLE = 'Add rate limiting to the public API';
const BODY = 'This PR adds a token bucket limiter. SECRET_BODY_TEXT';
const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);

const GENERATED: PrBriefGenerated = {
  summary: 'Adds a limiter in front of the router. SECRET_MODEL_SUMMARY',
  risks: [
    {
      kind: 'security',
      title: 'Config credential',
      explanation: 'SECRET_MODEL_EXPLANATION',
      severity: 'high',
      file_refs: ['./src/config.ts:12-14', 'ghost/missing.ts:3'],
    },
    { kind: 'api', title: 'Invented only', explanation: 'x', severity: 'low', file_refs: ['nowhere.ts'] },
  ],
  review_focus: [
    { file: './src/config.ts', line: 12, reason: 'credential next to rate limits' },
    { file: 'src/router.ts', line: 7, reason: 'blast caller, not changed' },
    { file: 'invented.ts', line: 1, reason: 'not in the PR' },
  ],
};

const SMART_DIFF: SmartDiff = {
  groups: [
    {
      role: 'core',
      files: [
        { path: 'src/config.ts', additions: 4, deletions: 1, finding_lines: [] },
        { path: 'src/limiter.ts', additions: 40, deletions: 0, finding_lines: [] },
      ],
    },
    { role: 'tests', files: [{ path: 'test/limiter.test.ts', additions: 20, deletions: 0, finding_lines: [] }] },
  ],
  split_suggestion: { too_big: false, total_lines: 65, proposed_splits: [] },
};

const BLAST: BlastRadius = {
  changed_symbols: [{ name: 'limit', file: 'src/limiter.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'limit',
      callers: [{ name: 'router', file: 'src/router.ts', line: 7, rank: 0.8 }],
      endpoints_affected: ['GET /x'],
      crons_affected: [],
    },
  ],
  summary: '1 symbol · 1 caller',
};

const PR_INTENT = {
  pr_id: 'pr-1',
  intent: 'Rate limit the public API',
  intent_class: 'feature',
  in_scope: ['limiter'],
  out_of_scope: ['billing'],
  confidence: 'high',
  source: 'model',
} as unknown as PrIntent;

// ---- fakes -----------------------------------------------------------------

interface RunRow {
  id: string;
  created: Parameters<BriefRepository['createBriefRun']>[0];
  completed?: Parameters<BriefRepository['completeBriefRun']>[1];
}

const makePull = (over: Partial<PullRow> = {}): PullRow =>
  ({ id: 'pr-1', workspaceId: WS, repoId: 'repo-1', number: 482, title: TITLE, headSha: HEAD, body: BODY, ...over }) as unknown as PullRow;
const REPO = { id: 'repo-1', owner: 'acme', name: 'api' } as unknown as RepoRow;

function makeFakeRepo(pull: PullRow, stored?: unknown) {
  const state = {
    pull,
    stored,
    upserts: [] as { prId: string; json: PrBrief }[],
    runs: [] as RunRow[],
  };
  const repo = {
    getPull: async (workspaceId: string, prId: string) =>
      workspaceId === WS && prId === state.pull.id ? state.pull : undefined,
    getRepo: async () => REPO,
    getBrief: async () => state.stored,
    upsertBrief: async (prId: string, json: PrBrief) => {
      state.stored = json;
      state.upserts.push({ prId, json });
    },
    createBriefRun: async (created: RunRow['created']) => {
      const id = `run-${state.runs.length + 1}`;
      state.runs.push({ id, created });
      return id;
    },
    completeBriefRun: async (id: string, completed: NonNullable<RunRow['completed']>) => {
      state.runs.find((r) => r.id === id)!.completed = completed;
    },
  };
  return { state, repo: repo as unknown as BriefRepository };
}

function makeLogger() {
  const lines: { level: 'info' | 'warn'; obj: Record<string, unknown>; msg?: string }[] = [];
  const logger: BriefLogger = {
    info: (obj, msg) => lines.push({ level: 'info', obj, msg }),
    warn: (obj, msg) => lines.push({ level: 'warn', obj, msg }),
  };
  return { lines, logger };
}

/** An LLM whose structured call waits until `release()`; counts calls. */
class GatedLLM extends MockLLMProvider {
  private gate!: () => void;
  private readonly opened = new Promise<void>((r) => (this.gate = r));
  release(): void {
    this.gate();
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const result = super.completeStructured(req);
    await this.opened;
    return result;
  }
}

/** An LLM whose structured call throws. */
class FailingLLM extends MockLLMProvider {
  constructor(private readonly error: Error) {
    super('openai');
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    throw this.error;
  }
}

const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');
const requestOf = (llm: MockLLMProvider, i = 0) => structuredCalls(llm)[i]!.req as StructuredRequest<PrBriefGenerated>;
const userPrompt = (llm: MockLLMProvider, i = 0) => requestOf(llm, i).messages.find((m) => m.role === 'user')!.content;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

interface SetupOpts {
  pull?: Partial<PullRow>;
  stored?: unknown;
  intent?: PrIntent | null | (() => Promise<PrIntent | null>);
  blast?: BlastRadius | (() => Promise<BlastRadius>);
  agents?: string[];
  specsByAgent?: Record<string, BriefSpecDoc[] | Error>;
  llm?: MockLLMProvider;
  choice?: FeatureModelChoice;
  llmDep?: (p: Provider) => Promise<MockLLMProvider>;
  timeoutMs?: number;
  now?: () => number;
}

function setup(o: SetupOpts = {}) {
  const fake = makeFakeRepo(makePull(o.pull), o.stored);
  const llm = o.llm ?? new MockLLMProvider('openai', { structuredBySchema: { PrBriefGenerated: GENERATED } });
  const choice = { current: o.choice ?? ({ provider: 'openai', model: 'gpt-4.1' } as FeatureModelChoice) };
  const asked = { providers: [] as string[], workspaces: [] as string[], specs: [] as { agentId: string; repoId: string }[] };
  const intentOpt = o.intent === undefined ? PR_INTENT : o.intent;
  const blastOpt = o.blast === undefined ? BLAST : o.blast;
  const agents = o.agents ?? ['agent-1'];
  const specsByAgent = o.specsByAgent ?? { 'agent-1': [{ path: 'docs/arch.md', content: 'Modules never import the db. SECRET_DOC_TEXT' }] };

  const deps: BriefServiceDeps = {
    repo: fake.repo,
    intent: { get: async () => (typeof intentOpt === 'function' ? intentOpt() : intentOpt) },
    blast: { getBlast: async () => (typeof blastOpt === 'function' ? blastOpt() : blastOpt) },
    smartDiff: { get: async () => SMART_DIFF },
    enabledAgentIds: async () => agents,
    specs: async ({ agentId, repo }) => {
      asked.specs.push({ agentId, repoId: repo.id });
      const r = specsByAgent[agentId] ?? [];
      if (r instanceof Error) throw r;
      return { docs: r };
    },
    llm: async (p) => {
      asked.providers.push(p);
      return o.llmDep ? o.llmDep(p) : llm;
    },
    resolveModel: async (ws) => {
      asked.workspaces.push(ws);
      return choice.current;
    },
    tokenizer: { count: approxTokens, head: approxHead },
    now: o.now ?? (() => NOW),
    timeoutMs: o.timeoutMs,
  };
  return { fake, llm, choice, asked, service: new BriefService(deps) };
}

// ---- generate --------------------------------------------------------------

describe('BriefService.generate: the one model call (AC-050, AC-051, AC-056, NFR-01)', () => {
  it('makes exactly one structured call on the risk_brief model with a 2,000-token output cap and stores a valid PrBrief', async () => {
    const c = setup({ choice: { provider: 'anthropic', model: 'claude-x' } as FeatureModelChoice });
    const res = await c.service.generate(WS, 'pr-1');

    const calls = structuredCalls(c.llm);
    expect(calls).toHaveLength(1);
    expect(c.llm.calls).toHaveLength(1); // no other model method either
    const req = requestOf(c.llm);
    expect(req.schemaName).toBe('PrBriefGenerated');
    expect(req.maxTokens).toBe(2000);
    expect(req.model).toBe('claude-x');
    // the workspace's risk_brief choice is resolved for the PR's workspace, and its provider is asked for
    expect(c.asked.workspaces).toEqual([WS]);
    expect(c.asked.providers).toEqual(['anthropic']);

    expect(res.stale).toBe(false);
    expect(PrBriefSchema.safeParse(res.brief).success).toBe(true);
    expect(c.fake.state.upserts).toHaveLength(1);
    expect(c.fake.state.upserts[0]!.prId).toBe('pr-1');
    expect(c.fake.state.upserts[0]!.json).toEqual(res.brief);
    expect(res.brief).toMatchObject({
      head_sha: HEAD,
      model: 'claude-x',
      provider: 'anthropic',
      tokens_in: 100,
      tokens_out: 50,
      cost_usd: 0.001,
      generated_at: new Date(NOW).toISOString(),
      history: null,
      missing_inputs: [],
      intent: { intent: 'Rate limit the public API', in_scope: ['limiter'], out_of_scope: ['billing'] },
      blast: BLAST,
    });
  });

  it('feeds the model the PR facts, attached specs and the listed files, then keeps only refs inside the PR or the sent blast callers (AC-052, AC-058..AC-060, EC-06, EC-07)', async () => {
    const c = setup();
    const { brief } = await c.service.generate(WS, 'pr-1');

    const user = userPrompt(c.llm);
    for (const part of [TITLE, 'token bucket limiter', 'Rate limit the public API', 'src/limiter.ts', 'src/router.ts', 'Modules never import the db']) {
      expect(user).toContain(part);
    }

    // risk 1 keeps the normalised in-PR ref and loses the invented one; risk 2 (only invented) is dropped
    expect(brief!.risks.risks).toHaveLength(1);
    expect(brief!.risks.risks[0]!.file_refs).toEqual(['src/config.ts:12-14']);
    // blast-caller-only file is kept (EC-07); the invented one is removed
    expect(brief!.review_focus.map((f) => f.file)).toEqual(['src/config.ts', 'src/router.ts']);
    // removed: ghost ref (1) + nowhere.ts ref (1) + invented.ts focus (1)
    expect(brief!.dropped_refs).toBe(3);
  });

  it('answers 502 and stores nothing when the model result violates the PrBrief contract (AC-056)', async () => {
    class BadResultLLM extends MockLLMProvider {
      override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
        const ok = await super.completeStructured(req);
        return { ...ok, tokensIn: 1.5 }; // not an integer: the stored brief would be invalid
      }
    }
    const c = setup({ llm: new BadResultLLM('openai', { structuredBySchema: { PrBriefGenerated: GENERATED } }) });
    const err = await c.service.generate(WS, 'pr-1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    // a plain error (500), never a ZodError (which the API would answer as a 422)
    expect((err as Error).name).not.toBe('ZodError');
    expect(c.fake.state.upserts).toHaveLength(0);
    expect(c.fake.state.runs[0]!.completed).toMatchObject({ status: 'failed' });
  });

  it('404 for a PR outside the workspace: no model resolution, no run row, no call (AC-019)', async () => {
    const c = setup();
    await expect(c.service.generate('other-ws', 'pr-1')).rejects.toBeInstanceOf(NotFoundError);
    await expect(c.service.generate(WS, 'missing')).rejects.toBeInstanceOf(NotFoundError);
    await expect(c.service.get('other-ws', 'pr-1')).rejects.toBeInstanceOf(NotFoundError);
    expect(c.asked.workspaces).toEqual([]);
    expect(c.llm.calls).toHaveLength(0);
    expect(c.fake.state.runs).toHaveLength(0);
  });
});

describe('BriefService.generate: missing inputs still produce a brief (AC-015, EC-01, EC-03, EC-04, EC-05, EC-02)', () => {
  it('intent null → brief generated, intent null, missing_inputs ["intent"] (EC-01)', async () => {
    const c = setup({ intent: null });
    const { brief } = await c.service.generate(WS, 'pr-1');
    expect(brief).toMatchObject({ intent: null, missing_inputs: ['intent'] });
    expect(userPrompt(c.llm)).not.toContain('## PR intent');
  });

  it('the blast read throws → brief generated, blast null, missing_inputs ["blast"] (EC-03)', async () => {
    const c = setup({
      blast: async () => {
        throw new Error('index unavailable');
      },
    });
    const { brief } = await c.service.generate(WS, 'pr-1');
    expect(brief).toMatchObject({ blast: null, missing_inputs: ['blast'] });
    expect(structuredCalls(c.llm)).toHaveLength(1);
  });

  it('a degraded blast is used (its callers count as allowed paths) and is not listed missing (EC-02)', async () => {
    const degraded: BlastRadius = { ...BLAST, degraded: true, reason: 'index_partial' };
    const c = setup({ blast: degraded });
    const { brief } = await c.service.generate(WS, 'pr-1');
    expect(brief!.missing_inputs).not.toContain('blast');
    expect(brief!.blast).toMatchObject({ degraded: true, reason: 'index_partial' });
    expect(userPrompt(c.llm)).toContain('index_partial');
    expect(brief!.review_focus.map((f) => f.file)).toContain('src/router.ts');
  });

  it('a blank PR description → missing_inputs ["description"] (EC-05)', async () => {
    for (const body of ['', '   \n ', null]) {
      const c = setup({ pull: { body } as Partial<PullRow> });
      const { brief } = await c.service.generate(WS, 'pr-1');
      expect(brief!.missing_inputs).toEqual(['description']);
    }
  });

  it('no enabled agent with attached docs, or none that can be read → missing_inputs ["specs"] (EC-04)', async () => {
    const none = setup({ agents: [] });
    expect((await none.service.generate(WS, 'pr-1')).brief!.missing_inputs).toEqual(['specs']);

    const empty = setup({ agents: ['a', 'b'], specsByAgent: { a: [], b: new Error('doc missing from the clone') } });
    expect((await empty.service.generate(WS, 'pr-1')).brief!.missing_inputs).toEqual(['specs']);
  });

  it('one agent failing to assemble its docs does not hide the docs of the others', async () => {
    const c = setup({
      agents: ['a', 'b'],
      specsByAgent: { a: new Error('boom'), b: [{ path: 'docs/b.md', content: 'B doc' }] },
    });
    const { brief } = await c.service.generate(WS, 'pr-1');
    expect(brief!.missing_inputs).not.toContain('specs');
    expect(userPrompt(c.llm)).toContain('B doc');
  });

  it('every input absent → all four names listed and the brief is still returned', async () => {
    const c = setup({
      pull: { body: '' },
      intent: null,
      agents: [],
      blast: async () => {
        throw new Error('down');
      },
    });
    const { brief } = await c.service.generate(WS, 'pr-1');
    expect(brief!.missing_inputs).toHaveLength(4);
    expect(new Set(brief!.missing_inputs)).toEqual(new Set(['intent', 'blast', 'description', 'specs']));
  });
});

describe('BriefService.generate: attached specs (AC-055)', () => {
  it('uses the union of the agents\' docs in attachment order, a shared path once (first agent\'s copy), and asks each agent with the PR\'s repo', async () => {
    const c = setup({
      agents: ['agent-a', 'agent-b'],
      specsByAgent: {
        'agent-a': [
          { path: 'docs/x.md', content: 'X-from-a' },
          { path: 'docs/y.md', content: 'Y-from-a' },
        ],
        'agent-b': [
          { path: 'docs/y.md', content: 'Y-from-b-duplicate' },
          { path: 'docs/z.md', content: 'Z-from-b' },
        ],
      },
    });
    await c.service.generate(WS, 'pr-1');
    const user = userPrompt(c.llm);
    const pos = (s: string) => user.indexOf(s);
    expect(pos('X-from-a')).toBeGreaterThan(-1);
    expect(pos('X-from-a')).toBeLessThan(pos('Y-from-a'));
    expect(pos('Y-from-a')).toBeLessThan(pos('Z-from-b'));
    expect(user).not.toContain('Y-from-b-duplicate');
    expect(c.asked.specs.sort((a, b) => a.agentId.localeCompare(b.agentId))).toEqual([
      { agentId: 'agent-a', repoId: 'repo-1' },
      { agentId: 'agent-b', repoId: 'repo-1' },
    ]);
  });
});

// ---- dedupe ----------------------------------------------------------------

describe('BriefService.generate: in-flight dedupe (AC-047, EC-10, NFR-07)', () => {
  it('two overlapping generates share one model call and the same result; the entry is released afterwards', async () => {
    const llm = new GatedLLM('openai', { structuredBySchema: { PrBriefGenerated: GENERATED } });
    const c = setup({ llm });

    const first = c.service.generate(WS, 'pr-1');
    const second = c.service.generate(WS, 'pr-1');
    await tick(10); // both are waiting on the same running generation
    expect(structuredCalls(llm)).toHaveLength(1);
    llm.release();
    const [a, b] = await Promise.all([first, second]);

    expect(structuredCalls(llm)).toHaveLength(1);
    expect(a).toEqual(b);
    expect(c.fake.state.upserts).toHaveLength(1);
    expect(c.fake.state.runs).toHaveLength(1);

    // released on success: a later request generates again
    await c.service.generate(WS, 'pr-1');
    expect(structuredCalls(llm)).toHaveLength(2);
  });

  it('a different PR is not deduped against a running one', async () => {
    const llm = new GatedLLM('openai', { structuredBySchema: { PrBriefGenerated: GENERATED } });
    const fake = makeFakeRepo(makePull());
    const service = new BriefService({
      repo: {
        ...fake.repo,
        getPull: async (_ws: string, prId: string) => makePull({ id: prId }),
        getBrief: async () => undefined,
        upsertBrief: async () => undefined,
        createBriefRun: async () => `run-${Math.random()}`,
        completeBriefRun: async () => undefined,
        getRepo: async () => REPO,
      } as unknown as BriefRepository,
      intent: { get: async () => null },
      blast: { getBlast: async () => BLAST },
      smartDiff: { get: async () => SMART_DIFF },
      enabledAgentIds: async () => [],
      specs: async () => ({ docs: [] }),
      llm: async () => llm,
      resolveModel: async () => ({ provider: 'openai', model: 'gpt-4.1' }) as FeatureModelChoice,
      tokenizer: { count: approxTokens, head: approxHead },
    });
    const p1 = service.generate(WS, 'pr-1');
    const p2 = service.generate(WS, 'pr-2');
    await tick(10);
    llm.release();
    await Promise.all([p1, p2]);
    expect(structuredCalls(llm)).toHaveLength(2);
  });

  it('EC-15: a generation whose caller never awaits it still finishes and stores the brief', async () => {
    const llm = new GatedLLM('openai', { structuredBySchema: { PrBriefGenerated: GENERATED } });
    const c = setup({ llm });
    void c.service.generate(WS, 'pr-1').catch(() => undefined); // the caller walks away
    await tick(10);
    expect(c.fake.state.upserts).toHaveLength(0);
    llm.release();
    await tick(20);
    expect(c.fake.state.upserts).toHaveLength(1);
    expect(c.fake.state.runs[0]!.completed).toMatchObject({ status: 'done' });
    // the next read shows it
    const read = await c.service.get(WS, 'pr-1');
    expect(read.brief).toEqual(c.fake.state.upserts[0]!.json);
  });
});

// ---- failures --------------------------------------------------------------

describe('BriefService.generate: failures (AC-018, AC-057, AC-064..AC-066, NFR-07, EC-17)', () => {
  it('a missing provider key rethrows the config error before any run row or model call (AC-064, EC-17)', async () => {
    const { logger, lines } = makeLogger();
    const c = setup({
      llmDep: async () => {
        throw new ConfigError('openai API key is not configured');
      },
    });
    const err = await c.service.generate(WS, 'pr-1', logger).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConfigError);
    expect(err).toMatchObject({ code: 'config_error', statusCode: 500 });
    expect((err as Error).message).toContain('openai');
    expect(c.llm.calls).toHaveLength(0);
    expect(c.fake.state.runs).toHaveLength(0);
    expect(c.fake.state.upserts).toHaveLength(0);
    expect(lines.filter((l) => l.obj.event === 'brief.failed')).toHaveLength(0);
  });

  it('a failing model call fails the run with its error, logs brief.failed and keeps the previously stored brief (AC-018, AC-057, AC-066)', async () => {
    const previous = (await setup().service.generate(WS, 'pr-1')).brief!;
    const { logger, lines } = makeLogger();
    const c = setup({ stored: previous, llm: new FailingLLM(new ExternalServiceError('model output invalid after retries')) });

    const err = await c.service.generate(WS, 'pr-1', logger).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err).toMatchObject({ code: 'external_service_error', statusCode: 502 });

    expect(c.fake.state.upserts).toHaveLength(0);
    expect((await c.service.get(WS, 'pr-1')).brief).toEqual(previous);

    expect(c.fake.state.runs).toHaveLength(1);
    expect(c.fake.state.runs[0]!.created).toMatchObject({ workspaceId: WS, prId: 'pr-1', provider: 'openai', model: 'gpt-4.1' });
    expect(c.fake.state.runs[0]!.completed).toMatchObject({ status: 'failed', error: 'model output invalid after retries' });

    const failed = lines.filter((l) => l.obj.event === 'brief.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]!.level).toBe('warn');
    expect(failed[0]!.obj).toMatchObject({ prId: 'pr-1', model: 'gpt-4.1', model_calls: 1 });
    expect(lines.filter((l) => l.obj.event === 'brief.generated')).toHaveLength(0);
  });

  it('keeps a very long failure text bounded on the run row', async () => {
    const c = setup({ llm: new FailingLLM(new Error('x'.repeat(5000))) });
    await c.service.generate(WS, 'pr-1').catch(() => undefined);
    const stored = c.fake.state.runs[0]!.completed!.error!;
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.length).toBeLessThanOrEqual(500);
  });

  it('a failed generation releases the dedupe entry: the next request calls the model again (NFR-07)', async () => {
    const llm = new FailingLLM(new Error('boom'));
    const c = setup({ llm });
    await expect(c.service.generate(WS, 'pr-1')).rejects.toThrow('boom');
    await expect(c.service.generate(WS, 'pr-1')).rejects.toThrow('boom');
    expect(structuredCalls(llm)).toHaveLength(2);
  });

  it('a generation slower than the timeout answers 504, fails the run, and a late result is neither stored nor logged (AC-065, AC-066, NFR-07)', async () => {
    const llm = new GatedLLM('openai', { structuredBySchema: { PrBriefGenerated: GENERATED } });
    const { logger, lines } = makeLogger();
    const c = setup({ llm, timeoutMs: 30 });

    const err = await c.service.generate(WS, 'pr-1', logger).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: 'brief_timeout', statusCode: 504 });

    expect(c.fake.state.runs).toHaveLength(1);
    expect(c.fake.state.runs[0]!.completed).toMatchObject({ status: 'failed' });
    expect(c.fake.state.runs[0]!.completed!.error).toMatch(/timed out/i);
    expect(lines.filter((l) => l.obj.event === 'brief.failed')).toHaveLength(1);

    // the provider call finishes after the answer: nothing is stored, the run stays failed
    llm.release();
    await tick(30);
    expect(c.fake.state.upserts).toHaveLength(0);
    expect(c.fake.state.stored).toBeUndefined();
    expect(c.fake.state.runs[0]!.completed).toMatchObject({ status: 'failed' });
    expect(lines.filter((l) => l.obj.event === 'brief.generated')).toHaveLength(0);

    // released on timeout: a new request starts a new generation
    const again = await c.service.generate(WS, 'pr-1');
    expect(again.brief).not.toBeNull();
    expect(structuredCalls(llm)).toHaveLength(2);
  });
});

// ---- logging ---------------------------------------------------------------

describe('BriefService.generate: structured log line (AC-062)', () => {
  it('logs one brief.generated line with the PR id, model, one model call, input tokens and dropped refs - and no PR, doc or model text', async () => {
    const { logger, lines } = makeLogger();
    const c = setup();
    const { brief } = await c.service.generate(WS, 'pr-1', logger);

    expect(lines).toHaveLength(1);
    expect(lines[0]!.level).toBe('info');
    expect(lines[0]!.obj).toMatchObject({
      event: 'brief.generated',
      prId: 'pr-1',
      model: 'gpt-4.1',
      model_calls: 1,
      dropped_refs: brief!.dropped_refs,
    });
    // the input token count is the size of what was sent, as the server tokenizer counts it
    const sent = requestOf(c.llm).messages.map((m) => m.content).join('\n');
    expect(Math.abs((lines[0]!.obj.input_tokens as number) - approxTokens(sent))).toBeLessThanOrEqual(3);
    expect(lines[0]!.obj.input_tokens).toBeLessThanOrEqual(12_000);

    const serialised = JSON.stringify(lines);
    for (const secret of [TITLE, 'SECRET_BODY_TEXT', 'SECRET_DOC_TEXT', 'SECRET_MODEL_SUMMARY', 'SECRET_MODEL_EXPLANATION', 'Rate limit the public API']) {
      expect(serialised).not.toContain(secret);
    }
  });

  it('the failure line carries no PR or model text either', async () => {
    const { logger, lines } = makeLogger();
    const c = setup({ llm: new FailingLLM(new Error('provider said SECRET_BODY_TEXT')) });
    await c.service.generate(WS, 'pr-1', logger).catch(() => undefined);
    const failed = lines.find((l) => l.obj.event === 'brief.failed')!;
    expect(failed.obj).toMatchObject({ prId: 'pr-1', model: 'gpt-4.1', model_calls: 1 });
    expect(JSON.stringify(failed)).not.toContain('SECRET_BODY_TEXT');
    expect(JSON.stringify(failed)).not.toContain(TITLE);
  });
});

// ---- run bookkeeping ---------------------------------------------------------

describe('BriefService.generate: agent run (AC-061)', () => {
  it('creates one run with the provider and model, then completes it done with tokens, cost, attempts and a duration', async () => {
    let t = NOW;
    // a clock that moves 250 ms per read makes the duration observable
    const c = setup({ now: () => (t += 250) });
    await c.service.generate(WS, 'pr-1');

    expect(c.fake.state.runs).toHaveLength(1);
    expect(c.fake.state.runs[0]!.created).toEqual({
      workspaceId: WS,
      prId: 'pr-1',
      provider: 'openai',
      model: 'gpt-4.1',
    });
    expect(c.fake.state.runs[0]!.completed).toMatchObject({
      status: 'done',
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      attempts: 1,
    });
    expect(c.fake.state.runs[0]!.completed!.durationMs).toBeGreaterThan(0);
  });
});

// ---- get -------------------------------------------------------------------

describe('BriefService.get (AC-040, AC-041, AC-044)', () => {
  it('no stored brief → { brief: null, stale: false } without touching a model or the model settings', async () => {
    const c = setup();
    expect(await c.service.get(WS, 'pr-1')).toEqual({ brief: null, stale: false });
    expect(c.llm.calls).toHaveLength(0);
    expect(c.asked.workspaces).toEqual([]);
    expect(c.asked.providers).toEqual([]);
  });

  it('returns the stored brief as is; stale is true exactly when the PR head moved since', async () => {
    const stored = (await setup().service.generate(WS, 'pr-1')).brief!;

    const same = setup({ stored });
    expect(await same.service.get(WS, 'pr-1')).toEqual({ brief: stored, stale: false });
    expect(same.llm.calls).toHaveLength(0);

    const moved = setup({ stored, pull: { headSha: 'ffff0000ffff0000' } });
    expect(await moved.service.get(WS, 'pr-1')).toEqual({ brief: stored, stale: true });
    expect(moved.llm.calls).toHaveLength(0);
  });

  it('a stored row in an older shape counts as no brief (the user can regenerate) and is logged', async () => {
    const { logger, lines } = makeLogger();
    const legacy = { intent: { intent: 'x', in_scope: [], out_of_scope: [] }, risks: { risks: [] }, history: { history: [] } };
    const c = setup({ stored: legacy });
    expect(await c.service.get(WS, 'pr-1', logger)).toEqual({ brief: null, stale: false });
    expect(lines.some((l) => l.obj.event === 'brief.unreadable')).toBe(true);
  });
});
