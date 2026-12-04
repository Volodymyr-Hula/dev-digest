/**
 * In-memory stand-in for the DevDigest HTTP API, injected as `fetchImpl`.
 * Only the nine routes the MCP server may call are implemented (spec FR-033).
 * Tests mutate `fake.state` and `fake.faults` directly to set up edge cases.
 */

export const FAKE_BASE_URL = 'http://127.0.0.1:13001';

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

export interface FakeFinding {
  severity: 'CRITICAL' | 'WARNING' | 'SUGGESTION';
  title: string;
  file: string;
  start_line: number;
  end_line: number;
  rationale: string;
  dismissed_at: string | null;
  [extra: string]: unknown;
}

export interface FakeReview {
  id: string;
  pr_id: string;
  agent_id: string | null;
  agent_name?: string;
  run_id: string | null;
  kind: 'summary' | 'review';
  verdict: 'request_changes' | 'approve' | 'comment' | null;
  summary: string | null;
  score: number | null;
  model: string;
  created_at: string;
  findings: FakeFinding[];
}

export interface FakeRun {
  run_id: string;
  status: string | null;
  error: string | null;
  duration_ms: number | null;
  findings_count: number | null;
  [extra: string]: unknown;
}

export interface FakeConvention {
  id: string;
  rule: string;
  evidence_path: string;
  evidence_lines: { start: number; end: number } | null;
  status: 'pending' | 'accepted' | 'rejected';
  [extra: string]: unknown;
}

export const SECRET_PROMPT = 'SECRET-SYSTEM-PROMPT-DO-NOT-LEAK';
export const PULL_ID = 'pull-3';
export const REPO_ID = 'repo-1';

const finding = (over: Partial<FakeFinding> & Pick<FakeFinding, 'severity' | 'title'>): FakeFinding => ({
  file: 'src/app.ts',
  start_line: 1,
  end_line: 1,
  rationale: 'because',
  dismissed_at: null,
  category: 'security',
  confidence: 0.9,
  evidence: null,
  ...over,
});

const review = (over: Partial<FakeReview> & Pick<FakeReview, 'id' | 'created_at' | 'findings'>): FakeReview => ({
  pr_id: PULL_ID,
  agent_id: 'a-sec',
  agent_name: 'Security Reviewer',
  run_id: null,
  kind: 'review',
  verdict: 'request_changes',
  summary: 'summary text',
  score: 40,
  model: 'm',
  ...over,
});

/** Findings the fake attaches to the review of every run started through POST /pulls/:id/review. */
export function newRunFindings(): FakeFinding[] {
  return [
    finding({
      severity: 'CRITICAL',
      title: 'SQL injection in login query',
      file: 'src/auth/login.ts',
      start_line: 42,
      end_line: 47,
      rationale: 'User input is concatenated into the SQL string.',
    }),
    finding({
      severity: 'CRITICAL',
      title: 'Hardcoded token (dismissed)',
      file: 'src/config.ts',
      dismissed_at: '2026-11-30T10:00:00Z',
    }),
    finding({ severity: 'WARNING', title: 'Missing rate limit', file: 'src/routes.ts', start_line: 9, end_line: 9 }),
  ];
}

/** An extended `GET /pulls/:id/blast` body: counts, limits and per-symbol extras the local schema must keep. */
export function blastBody(): Record<string, unknown> {
  return {
    changed_symbols: [{ name: 'parseToken', file: 'src/auth/token.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'parseToken',
        file: 'src/auth/token.ts',
        kind: 'function',
        rank: 0.9,
        callers: [
          { name: 'login', file: 'src/auth/login.ts', line: 42, rank: 0.8 },
          { name: 'refresh', file: 'src/auth/refresh.ts', line: 7 },
        ],
        callers_truncated: false,
        endpoints_affected: ['POST /login'],
        crons_affected: ['nightly-token-sweep'],
      },
    ],
    summary: '1 changed symbol reaches 2 callers, 1 endpoint and 1 cron.',
    counts: { symbols: 1, callers: 2, endpoints: 1, crons: 1 },
    limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
  };
}

export function createFakeApi() {
  const calls: Call[] = [];

  const state = {
    agents: [
      { id: 'a-gen', name: 'General Reviewer', description: 'All-round', model: 'gpt-x', enabled: true, system_prompt: 'general prompt', version: 1 },
      { id: 'a-sec', name: 'Security Reviewer', description: 'Finds vulns', model: 'gpt-x', enabled: true, system_prompt: SECRET_PROMPT, version: 3 },
      { id: 'a-perf', name: 'Performance Reviewer', description: 'Finds slow code', model: 'gpt-y', enabled: true, system_prompt: 'perf prompt', version: 1 },
      { id: 'a-api', name: 'API Contract Reviewer', description: 'Breaking changes', model: 'gpt-y', enabled: false, system_prompt: 'api prompt', version: 1 },
    ] as Record<string, unknown>[],
    repos: [
      { id: REPO_ID, owner: 'owner', name: 'name', full_name: 'owner/name' },
      { id: 'repo-2', owner: 'acme', name: 'other', full_name: 'acme/other' },
    ] as Record<string, unknown>[],
    pulls: {
      [REPO_ID]: [
        { id: PULL_ID, number: 3, title: 'Add login' },
        { id: null, number: 4, title: 'Not synced yet' },
        { id: 'pull-5', number: 5, title: 'Never reviewed' },
      ],
      'repo-2': [],
    } as Record<string, Record<string, unknown>[]>,
    runs: {
      [PULL_ID]: [
        { run_id: 'run-sec-2', status: 'done', error: null, duration_ms: 1200, findings_count: 4 },
        { run_id: 'run-sec-1', status: 'done', error: null, duration_ms: 900, findings_count: 1 },
        { run_id: 'run-running', status: 'running', error: null, duration_ms: null, findings_count: null },
        { run_id: 'run-failed', status: 'failed', error: 'LLM provider timeout', duration_ms: 50, findings_count: 0 },
        { run_id: 'run-reaped', status: 'failed', error: null, duration_ms: null, findings_count: null },
        { run_id: 'run-cancelled', status: 'cancelled', error: 'Cancelled by user', duration_ms: 10, findings_count: 0 },
      ],
      'pull-5': [],
    } as Record<string, FakeRun[]>,
    reviews: {
      [PULL_ID]: [
        review({
          id: 'rev-sec-old',
          run_id: 'run-sec-1',
          created_at: '2026-11-01T10:00:00Z',
          findings: [finding({ severity: 'CRITICAL', title: 'Old critical' })],
        }),
        review({
          id: 'rev-null',
          agent_id: null,
          agent_name: undefined as unknown as string,
          verdict: 'comment',
          created_at: '2026-11-01T12:00:00Z',
          findings: [finding({ severity: 'WARNING', title: 'Seeded warning' })],
        }),
        review({
          id: 'rev-gen-summary',
          agent_id: 'a-gen',
          agent_name: 'General Reviewer',
          kind: 'summary',
          created_at: '2026-11-02T09:00:00Z',
          findings: [finding({ severity: 'CRITICAL', title: 'Summary-only critical' })],
        }),
        review({
          id: 'rev-sec-new',
          run_id: 'run-sec-2',
          created_at: '2026-11-02T10:00:00Z',
          findings: [
            finding({ severity: 'SUGGESTION', title: 'Prefer const', file: 'src/a.ts', start_line: 7, end_line: 7 }),
            finding({ severity: 'WARNING', title: 'Long rationale', rationale: 'x'.repeat(700) }),
            finding({ severity: 'CRITICAL', title: 'Dismissed critical', dismissed_at: '2026-11-02T11:00:00Z' }),
            finding({
              severity: 'CRITICAL',
              title: 'Unsanitised redirect',
              file: 'src/db.ts',
              start_line: 10,
              end_line: 12,
              rationale: 'Open redirect.',
            }),
          ],
        }),
      ],
      'pull-5': [],
    } as Record<string, FakeReview[]>,
    conventions: {
      [REPO_ID]: [
        { id: 'c1', rule: 'Use zod at boundaries', evidence_path: 'src/api.ts', evidence_lines: { start: 3, end: 9 }, status: 'accepted', confidence: 0.8 },
        { id: 'c2', rule: 'No default exports', evidence_path: 'src/index.ts', evidence_lines: null, status: 'accepted', confidence: 0.7 },
        { id: 'c3', rule: 'Prefer pnpm', evidence_path: 'package.json', evidence_lines: { start: 1, end: 1 }, status: 'pending', confidence: 0.5 },
        { id: 'c4', rule: 'Tabs not spaces', evidence_path: '.editorconfig', evidence_lines: null, status: 'rejected', confidence: 0.2 },
      ],
      'repo-2': [],
    } as Record<string, FakeConvention[]>,

    /** GET /pulls/:id/blast bodies by pull id; a pull without an entry answers 404 not_found. */
    blast: { [PULL_ID]: blastBody() } as Record<string, unknown>,

    /** GET /pulls/:id/runs calls a new run needs before it leaves `running` (Infinity = never). */
    startPollsUntilDone: 2,
    startTerminalStatus: 'done' as 'done' | 'failed' | 'cancelled',
    startError: null as string | null,
    /** When false a `done` run never gets a review row. */
    storeReviewOnDone: true,
    startFindings: newRunFindings(),
  };

  const faults = {
    /** every request rejects like an unreachable host */
    unreachable: false,
    /** POST /pulls/:id/review answers 429 with a non-envelope body (rate-limit plugin shape) */
    status429: false,
    /** GET /agents answers 200 with a body that fails the local schema */
    badShape: false,
    /** per-request hook: return a Response to answer with it, 'reject' to fail the fetch */
    override: undefined as ((call: Call) => Response | 'reject' | undefined) | undefined,
  };

  let runSeq = 0;
  const pending = new Map<string, { pullId: string; remaining: number; agentId: string }>();

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const envelope = (status: number, code: string, message: string) =>
    json(status, { error: { code, message, details: null } });

  function settle(runId: string, pullId: string, agentId: string) {
    const run = (state.runs[pullId] ?? []).find((r) => r.run_id === runId);
    if (!run) return;
    run.status = state.startTerminalStatus;
    run.error = state.startError;
    run.duration_ms = 3100;
    run.findings_count = state.startFindings.length;
    if (state.startTerminalStatus === 'done' && state.storeReviewOnDone) {
      const agent = state.agents.find((a) => a.id === agentId);
      (state.reviews[pullId] ??= []).unshift(
        review({
          id: `rev-${runId}`,
          pr_id: pullId,
          agent_id: agentId,
          agent_name: String(agent?.name ?? ''),
          run_id: runId,
          created_at: '2030-01-01T00:00:00Z',
          findings: state.startFindings,
        }),
      );
    }
  }

  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? 'GET';
    if (init?.signal?.aborted) throw new DOMException('This operation was aborted', 'AbortError');
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const call: Call = { method, path: url.pathname, body };
    calls.push(call);

    if (faults.unreachable) throw new TypeError('fetch failed');
    const forced = faults.override?.(call);
    if (forced === 'reject') throw new TypeError('fetch failed');
    if (forced) return forced;

    const p = url.pathname;
    let m: RegExpMatchArray | null;

    if (method === 'GET' && p === '/agents') {
      return faults.badShape ? json(200, { agents: 'RAW-BODY-MARKER' }) : json(200, state.agents);
    }
    if (method === 'GET' && p === '/repos') return json(200, state.repos);
    if (method === 'GET' && (m = p.match(/^\/repos\/([^/]+)\/pulls$/))) {
      const list = state.pulls[m[1]!];
      return list ? json(200, list) : envelope(404, 'not_found', 'Repo not found');
    }
    if (method === 'GET' && (m = p.match(/^\/repos\/([^/]+)\/conventions$/))) {
      const items = state.conventions[m[1]!];
      return items
        ? json(200, { scan: null, items, stats: { total: items.length } })
        : envelope(404, 'not_found', 'Repo not found');
    }
    if (method === 'POST' && (m = p.match(/^\/pulls\/([^/]+)\/review$/))) {
      if (faults.status429) {
        return json(429, { statusCode: 429, error: 'Too Many Requests', message: 'Rate limit exceeded, retry in 1 minute' });
      }
      const pullId = m[1]!;
      if (!state.runs[pullId]) return envelope(404, 'not_found', 'Pull request not found');
      const agentId = String((body as { agentId?: string } | undefined)?.agentId ?? '');
      const runId = `run-new-${++runSeq}`;
      state.runs[pullId]!.unshift({ run_id: runId, status: 'running', error: null, duration_ms: null, findings_count: null });
      pending.set(runId, { pullId, remaining: state.startPollsUntilDone, agentId });
      return json(200, { pr_id: pullId, runs: [{ run_id: runId, agent_id: agentId }], reviews: [] });
    }
    if (method === 'GET' && (m = p.match(/^\/pulls\/([^/]+)\/runs$/))) {
      const pullId = m[1]!;
      for (const [runId, st] of pending) {
        if (st.pullId !== pullId) continue;
        st.remaining -= 1;
        if (st.remaining <= 0) {
          settle(runId, pullId, st.agentId);
          pending.delete(runId);
        }
      }
      return json(200, state.runs[pullId] ?? []);
    }
    if (method === 'GET' && (m = p.match(/^\/pulls\/([^/]+)\/reviews$/))) {
      return json(200, state.reviews[m[1]!] ?? []);
    }
    if (method === 'GET' && (m = p.match(/^\/pulls\/([^/]+)\/blast$/))) {
      const body = state.blast[m[1]!];
      return body === undefined ? envelope(404, 'not_found', 'Pull request not found') : json(200, body);
    }
    if (method === 'POST' && (m = p.match(/^\/runs\/([^/]+)\/cancel$/))) {
      return json(200, { ok: true });
    }
    return envelope(404, 'not_found', `no fake route for ${method} ${p}`);
  };

  return {
    fetch: fetchImpl as typeof fetch,
    calls,
    state,
    faults,
    /** `"GET /agents"`-style keys of every request so far. */
    keys: () => calls.map((c) => `${c.method} ${c.path}`),
    count: (method: string, pathRe: RegExp) => calls.filter((c) => c.method === method && pathRe.test(c.path)).length,
  };
}

export type FakeApi = ReturnType<typeof createFakeApi>;
