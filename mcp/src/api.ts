import { z } from 'zod';

export const DEFAULT_API_URL = 'http://127.0.0.1:13001';
/** Per-request cap; GET /repos/:id/pulls may run a GitHub sync (spec A-7). */
const REQUEST_TIMEOUT_MS = 30_000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** The only API routes this server may call (spec FR-033). */
const ALLOWED_ROUTES: ReadonlyArray<readonly [string, RegExp]> = [
  ['GET', /^\/agents$/],
  ['GET', /^\/repos$/],
  ['GET', /^\/repos\/[^/]+\/pulls$/],
  ['POST', /^\/pulls\/[^/]+\/review$/],
  ['GET', /^\/pulls\/[^/]+\/runs$/],
  ['POST', /^\/runs\/[^/]+\/cancel$/],
  ['GET', /^\/pulls\/[^/]+\/reviews$/],
  ['GET', /^\/repos\/[^/]+\/conventions$/],
  ['GET', /^\/pulls\/[^/]+\/blast$/],
];

/** Throws with the reason when `raw` is not a loopback http(s) URL (spec FR-034). */
export function resolveApiUrl(raw?: string): string {
  const value = raw?.trim() || DEFAULT_API_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`DEVDIGEST_API_URL is not a valid URL: ${value}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`DEVDIGEST_API_URL must be http(s), got ${url.protocol}`);
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(
      `DEVDIGEST_API_URL host must be 127.0.0.1, localhost or ::1 (the API has no auth), got ${url.hostname}`,
    );
  }
  return value.replace(/\/+$/, '');
}

export class DevDigestApiError extends Error {
  constructor(
    readonly kind: 'unreachable' | 'http' | 'bad_response',
    readonly route: string,
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'DevDigestApiError';
  }
}

// Narrow response schemas: z.object strips unknown keys, so server additions do not break us.
const Agent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  model: z.string(),
});
const Repo = z.object({ id: z.string(), full_name: z.string() });
const Pull = z.object({ id: z.string().nullish(), number: z.number().int() });
const StartedReview = z.object({ runs: z.array(z.object({ run_id: z.string() })) });
const Run = z.object({
  run_id: z.string(),
  status: z.string().nullable(),
  error: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  findings_count: z.number().int().nullable(),
});
const Finding = z.object({
  severity: z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']),
  title: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  rationale: z.string(),
  dismissed_at: z.string().nullable(),
});
const Review = z.object({
  run_id: z.string().nullable(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullish(),
  kind: z.enum(['summary', 'review']),
  verdict: z.enum(['request_changes', 'approve', 'comment']).nullable(),
  summary: z.string().nullable(),
  score: z.number().int().nullable(),
  created_at: z.string(),
  findings: z.array(Finding),
});
const Convention = z.object({
  rule: z.string(),
  evidence_path: z.string(),
  evidence_lines: z.object({ start: z.number().int(), end: z.number().int() }).nullable(),
  status: z.enum(['pending', 'accepted', 'rejected']),
});
const Conventions = z.object({ items: z.array(Convention) });
const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
  rank: z.number().optional(),
  endpoints: z.array(z.string()).optional(),
  crons: z.array(z.string()).optional(),
});
const BlastDownstream = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
  file: z.string().optional(),
  kind: z.string().optional(),
  rank: z.number().optional(),
  callers_truncated: z.boolean().optional(),
});
const BlastRadius = z.object({
  changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() })),
  downstream: z.array(BlastDownstream),
  summary: z.string(),
  counts: z
    .object({ symbols: z.number().int(), callers: z.number().int(), endpoints: z.number().int(), crons: z.number().int() })
    .optional(),
  limits: z.object({ max_callers_per_symbol: z.number().int(), bfs_depth: z.number().int() }).optional(),
  degraded: z.boolean().optional(),
  // Open string: a new server-side reason must not turn the tool into isError.
  // Known today: flag_off, index_failed, index_partial, repo_too_large, no_data.
  reason: z.string().optional(),
});

export type ApiAgent = z.infer<typeof Agent>;
export type ApiRepo = z.infer<typeof Repo>;
export type ApiPull = z.infer<typeof Pull>;
export type ApiRun = z.infer<typeof Run>;
export type ApiFinding = z.infer<typeof Finding>;
export type ApiReview = z.infer<typeof Review>;
export type ApiConvention = z.infer<typeof Convention>;
export type ApiBlastRadius = z.infer<typeof BlastRadius>;

export class DevDigestApi {
  constructor(
    readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  listAgents(signal?: AbortSignal): Promise<ApiAgent[]> {
    return this.request('GET', '/agents', z.array(Agent), { signal });
  }

  listRepos(signal?: AbortSignal): Promise<ApiRepo[]> {
    return this.request('GET', '/repos', z.array(Repo), { signal });
  }

  listPulls(repoId: string, signal?: AbortSignal): Promise<ApiPull[]> {
    return this.request('GET', `/repos/${encodeURIComponent(repoId)}/pulls`, z.array(Pull), { signal });
  }

  /** Starts exactly one run for `agentId` (never `all`). */
  startReview(pullId: string, agentId: string, signal?: AbortSignal): Promise<{ runs: { run_id: string }[] }> {
    return this.request('POST', `/pulls/${encodeURIComponent(pullId)}/review`, StartedReview, {
      signal,
      body: { agentId },
    });
  }

  listRuns(pullId: string, signal?: AbortSignal): Promise<ApiRun[]> {
    return this.request('GET', `/pulls/${encodeURIComponent(pullId)}/runs`, z.array(Run), { signal });
  }

  async cancelRun(runId: string, signal?: AbortSignal): Promise<void> {
    await this.request('POST', `/runs/${encodeURIComponent(runId)}/cancel`, z.unknown(), { signal });
  }

  listReviews(pullId: string, signal?: AbortSignal): Promise<ApiReview[]> {
    return this.request('GET', `/pulls/${encodeURIComponent(pullId)}/reviews`, z.array(Review), { signal });
  }

  async listConventions(repoId: string, signal?: AbortSignal): Promise<ApiConvention[]> {
    const res = await this.request('GET', `/repos/${encodeURIComponent(repoId)}/conventions`, Conventions, {
      signal,
    });
    return res.items;
  }

  getBlastRadius(pullId: string, signal?: AbortSignal): Promise<ApiBlastRadius> {
    return this.request('GET', `/pulls/${encodeURIComponent(pullId)}/blast`, BlastRadius, { signal });
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    schema: z.ZodType<T>,
    opts: { signal?: AbortSignal | undefined; body?: unknown },
  ): Promise<T> {
    const route = `${method} ${path}`;
    if (!ALLOWED_ROUTES.some(([m, re]) => m === method && re.test(path))) {
      throw new Error(`route not on the DevDigest MCP allow-list: ${route}`);
    }
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        signal,
        ...(opts.body !== undefined
          ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(opts.body) }
          : {}),
      });
    } catch (e) {
      // A caller-initiated abort is not "unreachable": let the tool layer see it.
      if (opts.signal?.aborted) throw e;
      throw new DevDigestApiError('unreachable', route, (e as Error).message);
    }

    if (!res.ok) {
      const { code, message } = await readEnvelope(res);
      throw new DevDigestApiError('http', route, message, res.status, code);
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new DevDigestApiError('bad_response', route, 'response is not valid JSON', res.status);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue ? `${issue.path.join('.') || '(root)'}: ${issue.message}` : 'schema mismatch';
      throw new DevDigestApiError('bad_response', route, where, res.status);
    }
    return parsed.data;
  }
}

/** Extracts `{ error: { code, message } }` without ever echoing the raw body. */
async function readEnvelope(res: Response): Promise<{ code?: string; message: string }> {
  try {
    const body = (await res.json()) as { error?: { code?: unknown; message?: unknown }; message?: unknown };
    const message = body.error?.message ?? body.message;
    const code = body.error?.code;
    return {
      message: typeof message === 'string' ? message : res.statusText || `HTTP ${res.status}`,
      ...(typeof code === 'string' ? { code } : {}),
    };
  } catch {
    return { message: res.statusText || `HTTP ${res.status}` };
  }
}
