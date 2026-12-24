/**
 * Pure helpers for the review service (side-effect free; operate purely on
 * their arguments — no DB / network / `this`).
 */
import type { FindingRow, PullRow, ReviewRow } from './repository.js';

// reduceReviews + sliceDiff live in @devdigest/reviewer-core (pure engine logic
// shared with the CI runner); re-exported here for backward-compatible imports.
export { reduceReviews, sliceDiff } from '@devdigest/reviewer-core';
// Shared with the evals module, so it lives in platform/; re-exported for existing imports.
export { renderSkillsForPrompt, type PromptSkill } from '../../platform/skill-prompt.js';
// Shared with the multi-agent module.
export { findingRowToDto, type ReviewDtoFinding };
import { findingRowToDto, type ReviewDtoFinding } from '../../platform/finding-dto.js';
import { REVIEW_TASK_RULES } from './constants.js';

export interface ReviewDto {
  id: string;
  pr_id: string;
  agent_id: string | null;
  run_id: string | null;
  agent_name?: string | null;
  kind: 'summary' | 'review';
  verdict: string | null;
  summary: string | null;
  score: number | null;
  model: string | null;
  grounding?: string | null;
  created_at: string;
  findings: ReviewDtoFinding[];
}

export function reviewToDto(
  review: ReviewRow,
  findings: FindingRow[],
  agentName?: string | null,
  evalCaseIds: ReadonlyMap<string, string> = new Map(),
  memoryIds: ReadonlyMap<string, string> = new Map(),
): ReviewDto {
  return {
    id: review.id,
    pr_id: review.prId,
    agent_id: review.agentId,
    run_id: review.runId,
    agent_name: agentName ?? null,
    kind: review.kind as 'summary' | 'review',
    verdict: review.verdict,
    summary: review.summary,
    score: review.score,
    model: review.model,
    created_at: review.createdAt.toISOString(),
    findings: findings.map((f) =>
      findingRowToDto(f, evalCaseIds.get(f.id) ?? null, memoryIds.get(f.id) ?? null),
    ),
  };
}

/**
 * Build the per-run task instruction line for a PR.
 *
 * The TRUSTED part (ours) states the task and the non-negotiable rule: review
 * the whole diff and never withhold a security/correctness finding.
 */
export function taskLine(pull: PullRow): string {
  return `Review pull request #${pull.number} "${pull.title}" by ${pull.author}. ${REVIEW_TASK_RULES}`;
}
