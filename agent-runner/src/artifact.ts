import type { Finding, Verdict } from '@devdigest/shared';
import { CiResultArtifact } from '@devdigest/shared';
import { RunnerError } from './errors.js';

/** Runner version string embedded in every artifact (informational only). */
export const RUNNER_VERSION = '2';

export interface BuildResultArtifactInput {
  /** Grounded findings only. */
  findings: Finding[];
  gateTriggered: boolean;
  blockers: number;
  agent: string;
  agentSlug: string;
  /** "owner/name". */
  repo: string;
  prNumber: number;
  headSha: string;
  runId: number;
  runAttempt: number;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number;
}

const INT4_MAX = 2_147_483_647;

function int4OrNull(value: number): number | null {
  const rounded = Math.round(value);
  return rounded >= 0 && rounded <= INT4_MAX ? rounded : null;
}

function verdictOf(input: BuildResultArtifactInput): Verdict {
  if (input.gateTriggered) return 'request_changes';
  return input.findings.length === 0 ? 'approve' : 'comment';
}

function severityCounts(findings: Finding[]): { critical: number; warning: number; suggestion: number } {
  const counts = { critical: 0, warning: 0, suggestion: 0 };
  for (const f of findings) {
    if (f.severity === 'CRITICAL') counts.critical++;
    else if (f.severity === 'WARNING') counts.warning++;
    else counts.suggestion++;
  }
  return counts;
}

/**
 * Build + validate the `devdigest-result.json` artifact. Validated against
 * the SAME `CiResultArtifact` Zod contract the studio's sync will `safeParse`
 * on the way back in, so a malformed artifact fails loudly here rather than
 * silently on ingest.
 */
export function buildResultArtifact(input: BuildResultArtifactInput): CiResultArtifact {
  const counts = severityCounts(input.findings);
  const candidate = {
    agent: input.agent.slice(0, 200),
    agent_slug: input.agentSlug,
    repo: input.repo,
    pr_number: input.prNumber,
    head_sha: input.headSha,
    workflow_run_id: input.runId,
    run_attempt: input.runAttempt,
    verdict: verdictOf(input),
    findings_count: input.findings.length,
    critical: counts.critical,
    warning: counts.warning,
    suggestion: counts.suggestion,
    blockers: input.blockers,
    model: input.model.slice(0, 200),
    tokens_in: int4OrNull(input.tokensIn),
    tokens_out: int4OrNull(input.tokensOut),
    cost_usd: input.costUsd != null && input.costUsd >= 0 ? input.costUsd : null,
    duration_ms: int4OrNull(input.durationMs) ?? 0,
    version: RUNNER_VERSION,
  };
  const result = CiResultArtifact.safeParse(candidate);
  if (!result.success) {
    // Should be unreachable — every field above is shaped to the schema. If
    // this ever fires it's a genuine internal bug, not a user/config error.
    throw new RunnerError(
      `Internal error: built result artifact failed CiResultArtifact validation: ${result.error.message}`,
    );
  }
  return result.data;
}
