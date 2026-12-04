import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DevDigestApiError, type ApiFinding, type ApiReview, type DevDigestApi } from './api.js';
import { mapError, toolError, toolOk, ToolFailure } from './errors.js';
import { defaultSleep, waitForRun, type SleepFn } from './poll.js';
import { resolveAgent, resolvePull, resolveRepo } from './resolve.js';
import * as schemas from './tool-schemas.js';

export interface ToolOptions {
  pollIntervalMs?: number;
  runTimeoutMs?: number;
  sleep?: SleepFn;
  now?: () => number;
}

const RATIONALE_MAX = 600;
const REVIEW_REFETCH_ATTEMPTS = 3;
const REVIEW_REFETCH_DELAY_MS = 1000;
const SEVERITY_ORDER = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 } as const;

export function formatLines(start: number, end: number): string {
  return start === end ? `${start}` : `${start}-${end}`;
}

function activeFindings(findings: ApiFinding[]): ApiFinding[] {
  return findings.filter((f) => !f.dismissed_at);
}

export function severityCounts(findings: ApiFinding[]) {
  const active = activeFindings(findings);
  const count = (s: ApiFinding['severity']) => active.filter((f) => f.severity === s).length;
  return { critical: count('CRITICAL'), warning: count('WARNING'), suggestion: count('SUGGESTION') };
}

/** Non-dismissed findings, CRITICAL first, as the compact shape the model sees. */
export function summarizeFindings(findings: ApiFinding[]) {
  return activeFindings(findings)
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    .map((f) => ({
      severity: f.severity,
      title: f.title,
      file: f.file,
      lines: formatLines(f.start_line, f.end_line),
      rationale: f.rationale.length > RATIONALE_MAX ? `${f.rationale.slice(0, RATIONALE_MAX)}…` : f.rationale,
    }));
}

/** Newest `kind: 'review'` review per agent; `agent_id = null` is its own bucket. */
export function latestPerAgent(reviews: ApiReview[]): ApiReview[] {
  const sorted = reviews
    .filter((r) => r.kind === 'review')
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const seen = new Set<string | null>();
  return sorted.filter((r) => (seen.has(r.agent_id) ? false : (seen.add(r.agent_id), true)));
}

function reviewOut(r: ApiReview) {
  return {
    run_id: r.run_id ?? undefined,
    agent_name: r.agent_name ?? undefined,
    verdict: r.verdict,
    summary: r.summary ?? undefined,
    score: r.score,
    findings: summarizeFindings(r.findings),
  };
}

function failedRunText(runId: string, status: string | null, error: string | null): string {
  return error
    ? `Run ${runId} ${status}: ${error}`
    : `Run ${runId} ${status} without an error message: it was interrupted (most likely an API restart). Retry.`;
}

export function registerTools(server: McpServer, api: DevDigestApi, opts: ToolOptions = {}): void {
  const pollIntervalMs = opts.pollIntervalMs ?? 2500;
  const runTimeoutMs = opts.runTimeoutMs ?? 600_000;
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? Date.now;
  const readOnly = { readOnlyHint: true, openWorldHint: false } as const;

  server.registerTool(
    'list_agents',
    {
      title: 'List DevDigest reviewer agents',
      description:
        'Call first when the user names a DevDigest reviewer agent or asks which reviewers exist, to get exact agent names for run_agent_on_pr. ' +
        'Returns id, name, description, enabled flag and model of each agent.',
      inputSchema: schemas.listAgentsInput,
      outputSchema: schemas.listAgentsOutput,
      annotations: readOnly,
    },
    async (_args, extra) => {
      try {
        const agents = await api.listAgents(extra.signal);
        return toolOk({
          agents: agents.map((a) => ({
            id: a.id,
            name: a.name,
            description: a.description,
            enabled: a.enabled,
            model: a.model,
          })),
        });
      } catch (e) {
        return toolError(mapError(e, api.baseUrl));
      }
    },
  );

  server.registerTool(
    'run_agent_on_pr',
    {
      title: 'Run a DevDigest agent on a PR',
      description:
        'Call when the user asks DevDigest to review a PR with a specific agent; it starts the run and waits (1–5 min) until it finishes. ' +
        'Returns the verdict, score and finding counts by severity; call get_findings for the findings themselves.',
      inputSchema: schemas.runAgentInput,
      outputSchema: schemas.runAgentOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args, extra) => {
      const { signal } = extra;
      let runId: string | undefined;
      try {
        const agent = resolveAgent(await api.listAgents(signal), args.agent);
        const { pullId } = await resolvePull(api, args.repo, args.pr_number, signal);
        const started = await api.startReview(pullId, agent.id, signal);
        const first = started.runs[0];
        if (!first) throw new ToolFailure('DevDigest started no run for this agent. Retry.');
        const startedId = first.run_id;
        runId = startedId;

        const progressToken = extra._meta?.progressToken;
        let tick = 0;
        const outcome = await waitForRun({
          api,
          pullId,
          runId: startedId,
          intervalMs: pollIntervalMs,
          timeoutMs: runTimeoutMs,
          signal,
          sleep,
          now,
          onTick: async ({ elapsedMs }) => {
            if (progressToken === undefined) return;
            tick += 1;
            await extra
              .sendNotification({
                method: 'notifications/progress',
                params: {
                  progressToken,
                  progress: tick,
                  message: `${agent.name} is reviewing ${args.repo}#${args.pr_number} (${Math.round(elapsedMs / 1000)}s elapsed)`,
                },
              })
              .catch(() => {}); // progress is best-effort
          },
        });

        switch (outcome.kind) {
          case 'aborted':
            await api.cancelRun(startedId).catch(() => {});
            return toolError(`Run ${startedId} was cancelled because the tool call was cancelled.`);
          case 'timeout':
            return toolError(
              `Run ${startedId} is still running after ${Math.round(runTimeoutMs / 1000)}s; it was not cancelled. ` +
                `Call get_findings with run_id "${startedId}" later.`,
            );
          case 'missing':
            return toolError(`Run ${startedId} no longer exists on this PR.`);
          case 'terminal': {
            const { run } = outcome;
            if (run.status !== 'done') return toolError(failedRunText(startedId, run.status, run.error));
            let review: ApiReview | undefined;
            for (let attempt = 0; attempt < REVIEW_REFETCH_ATTEMPTS && !review; attempt++) {
              if (attempt > 0) await sleep(REVIEW_REFETCH_DELAY_MS, signal);
              review = (await api.listReviews(pullId, signal)).find((r) => r.run_id === startedId);
            }
            const counts = review ? severityCounts(review.findings) : { critical: 0, warning: 0, suggestion: 0 };
            return toolOk({
              run_id: startedId,
              agent_name: agent.name,
              status: 'done' as const,
              verdict: review?.verdict ?? null,
              score: review?.score ?? null,
              counts,
              findings_count: review
                ? counts.critical + counts.warning + counts.suggestion
                : (run.findings_count ?? 0),
              duration_ms: run.duration_ms,
            });
          }
        }
      } catch (e) {
        const text = mapError(e, api.baseUrl);
        return toolError(
          runId
            ? `${text} Run ${runId} was already started; call get_findings with run_id "${runId}" later.`
            : text,
        );
      }
    },
  );

  server.registerTool(
    'get_findings',
    {
      title: 'Get DevDigest findings for a PR',
      description:
        'Call after run_agent_on_pr, or when the user asks what DevDigest found on a PR, to get the verdict and non-dismissed findings. ' +
        'Returns the latest review per agent, or the review of one run when run_id is given; findings are sorted CRITICAL first.',
      inputSchema: schemas.getFindingsInput,
      outputSchema: schemas.getFindingsOutput,
      annotations: readOnly,
    },
    async (args, extra) => {
      const { signal } = extra;
      try {
        const { pullId } = await resolvePull(api, args.repo, args.pr_number, signal);
        const reviews = await api.listReviews(pullId, signal);

        if (args.run_id !== undefined) {
          const match = reviews.find((r) => r.run_id === args.run_id && r.kind === 'review');
          if (match) return toolOk({ reviews: [reviewOut(match)] });
          const run = (await api.listRuns(pullId, signal)).find((r) => r.run_id === args.run_id);
          if (!run) return toolError(`No such run on this PR: ${args.run_id}.`);
          if (run.status === 'failed' || run.status === 'cancelled') {
            return toolError(failedRunText(run.run_id, run.status, run.error));
          }
          return toolError(
            run.status === 'done'
              ? `Run ${run.run_id} is done but its review is not stored yet; retry shortly.`
              : `Run ${run.run_id} is still running; retry shortly.`,
          );
        }

        const latest = latestPerAgent(reviews);
        if (latest.length === 0) {
          return toolError('No DevDigest review for this PR yet; call run_agent_on_pr.');
        }
        return toolOk({ reviews: latest.map(reviewOut) });
      } catch (e) {
        return toolError(mapError(e, api.baseUrl));
      }
    },
  );

  server.registerTool(
    'get_conventions',
    {
      title: 'Get repo conventions from DevDigest',
      description:
        "Call when you need this repo's house rules as extracted by DevDigest (for review or code changes). " +
        'Returns each rule with the file and lines that evidence it; accepted rules by default.',
      inputSchema: schemas.getConventionsInput,
      outputSchema: schemas.getConventionsOutput,
      annotations: readOnly,
    },
    async (args, extra) => {
      try {
        const { repoId } = await resolveRepo(api, args.repo, extra.signal);
        const items = await api.listConventions(repoId, extra.signal);
        const conventions = items
          .filter((c) => args.status === 'all' || c.status === args.status)
          .map((c) => ({
            rule: c.rule,
            evidence_path: c.evidence_path,
            evidence_lines: c.evidence_lines ? `${c.evidence_lines.start}-${c.evidence_lines.end}` : undefined,
          }));
        return toolOk(
          { conventions },
          conventions.length === 0
            ? `No ${args.status} conventions for ${args.repo}. Run a conventions scan in the DevDigest UI.`
            : undefined,
        );
      } catch (e) {
        return toolError(mapError(e, api.baseUrl));
      }
    },
  );

  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get blast radius of a PR',
      description:
        "Call when the user asks what a PR's changes could break: which callers, endpoints and crons they reach. " +
        'Returns changed symbols, downstream callers per symbol, affected endpoints and crons, with counts and a summary; ' +
        'when the repo index is missing or partial it still returns what it has with degraded: true and a reason.',
      inputSchema: schemas.getBlastRadiusInput,
      outputSchema: schemas.getBlastRadiusOutput,
      annotations: readOnly,
    },
    async (args, extra) => {
      const { signal } = extra;
      try {
        const { pullId, fullName } = await resolvePull(api, args.repo, args.pr_number, signal);
        try {
          // The route body is returned unchanged: the MCP result must equal what the UI shows.
          return toolOk(await api.getBlastRadius(pullId, signal));
        } catch (e) {
          if (e instanceof DevDigestApiError && e.kind === 'http' && e.status === 404) {
            throw new ToolFailure(
              `PR #${args.pr_number} of ${fullName} was not found by DevDigest. ` +
                'Open the repo in DevDigest so its PRs sync, then retry.',
            );
          }
          throw e;
        }
      } catch (e) {
        return toolError(mapError(e, api.baseUrl));
      }
    },
  );
}
