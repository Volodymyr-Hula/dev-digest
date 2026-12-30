/** A downloaded result is untrusted: read it under a cap, then check it against GitHub's data. */
import { CiResultArtifact } from '@devdigest/shared';
import { inflateEntryCapped } from '../../platform/zip.js';
import { MAX_RESULT_BYTES, REASON_INVALID, REASON_UNVERIFIED, RESULT_FILE } from './constants.js';

/** What GitHub itself says about the job a result claims to come from. */
export interface RunFacts {
  repo: string;
  pullNumbers: readonly number[];
  headSha: string | null;
  runId: number;
  attempt: number;
  slug: string;
}

/** The result of an artifact zip; null when it is missing, over the cap or off contract. */
export function parseResultZip(zip: Uint8Array): CiResultArtifact | null {
  let json: unknown;
  try {
    const bytes = inflateEntryCapped(zip, RESULT_FILE, MAX_RESULT_BYTES);
    if (!bytes) return null;
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const parsed = CiResultArtifact.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** null when the result matches the run; otherwise the reason it is rejected. */
export function verify(result: CiResultArtifact, facts: RunFacts): string | null {
  const sameRun =
    result.repo.toLowerCase() === facts.repo.toLowerCase() &&
    facts.pullNumbers.includes(result.pr_number) &&
    result.head_sha === facts.headSha &&
    result.workflow_run_id === facts.runId &&
    result.run_attempt === facts.attempt &&
    result.agent_slug === facts.slug;
  if (!sameRun) return REASON_UNVERIFIED;
  const counted = result.critical + result.warning + result.suggestion;
  return counted === result.findings_count ? null : REASON_INVALID;
}
