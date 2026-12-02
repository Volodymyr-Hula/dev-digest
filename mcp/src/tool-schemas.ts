import { z } from 'zod';

const repo = z
  .string()
  .regex(/^[\w.-]+\/[\w.-]+$/)
  .describe('Repository as owner/name, exactly as imported in DevDigest, e.g. "acme/api"');
const prNumber = z.number().int().positive().describe('Pull request number within the repo');

const Severity = z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']);
const Verdict = z.enum(['request_changes', 'approve', 'comment']);

export const listAgentsInput = {};
export const listAgentsOutput = {
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      enabled: z.boolean(),
      model: z.string(),
    }),
  ),
};

export const runAgentInput = {
  repo,
  pr_number: prNumber,
  agent: z.string().min(1).describe('Agent name from list_agents, or its id'),
};
export const runAgentOutput = {
  run_id: z.string(),
  agent_name: z.string(),
  status: z.literal('done'),
  verdict: Verdict.nullable(),
  score: z.number().int().nullable(),
  counts: z.object({ critical: z.number().int(), warning: z.number().int(), suggestion: z.number().int() }),
  findings_count: z.number().int(),
  duration_ms: z.number().int().nullable(),
};

export const getFindingsInput = {
  repo,
  pr_number: prNumber,
  run_id: z
    .string()
    .optional()
    .describe('A run_id returned by run_agent_on_pr; omit for the latest review of every agent'),
};
export const getFindingsOutput = {
  reviews: z.array(
    z.object({
      run_id: z.string().optional(),
      agent_name: z.string().optional(),
      verdict: Verdict.nullable(),
      summary: z.string().optional(),
      score: z.number().int().nullable(),
      findings: z.array(
        z.object({
          severity: Severity,
          title: z.string(),
          file: z.string(),
          lines: z.string(),
          rationale: z.string(),
        }),
      ),
    }),
  ),
};

export const getConventionsInput = {
  repo,
  status: z
    .enum(['accepted', 'pending', 'rejected', 'all'])
    .default('accepted')
    .describe('Which conventions to return by review status; defaults to accepted'),
};
export const getConventionsOutput = {
  conventions: z.array(
    z.object({ rule: z.string(), evidence_path: z.string(), evidence_lines: z.string().optional() }),
  ),
};

export const getBlastRadiusInput = { repo, pr_number: prNumber };
export const getBlastRadiusOutput = {
  changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() })),
  downstream: z.array(
    z.object({
      symbol: z.string(),
      callers: z.array(
        z.object({
          name: z.string(),
          file: z.string(),
          line: z.number().int(),
          rank: z.number().optional(),
          endpoints: z.array(z.string()).optional(),
          crons: z.array(z.string()).optional(),
        }),
      ),
      endpoints_affected: z.array(z.string()),
      crons_affected: z.array(z.string()),
      file: z.string().optional(),
      kind: z.string().optional(),
      rank: z.number().optional(),
      callers_truncated: z.boolean().optional(),
    }),
  ),
  summary: z.string(),
  counts: z
    .object({ symbols: z.number().int(), callers: z.number().int(), endpoints: z.number().int(), crons: z.number().int() })
    .optional(),
  limits: z.object({ max_callers_per_symbol: z.number().int(), bfs_depth: z.number().int() }).optional(),
  degraded: z.boolean().optional(),
  // Open string: a new server-side reason must not turn the tool into isError.
  // Known today: flag_off, index_failed, index_partial, repo_too_large, no_data.
  reason: z.string().optional(),
};
