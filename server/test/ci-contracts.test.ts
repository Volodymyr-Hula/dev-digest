import { describe, expect, it } from 'vitest';
import {
  CI_WORKFLOW_MAX_CHARS,
  CiExportInput,
  CiPreviewInput,
  CiResultArtifact,
  CiRunsQuery,
} from '@devdigest/shared';

/**
 * Export-to-CI contracts at the API and artifact boundaries (specs/export-to-ci.md
 * AC-002, AC-012, AC-064, AC-083; contracts C-02, C-04, C-06).
 */

const REPO = 'acme/web';
const UUID = '3f8b1c2e-7a4d-4e11-9c55-0d6f2a1b9e77';

describe('CiPreviewInput / CiExportInput', () => {
  it('defaults an export to GitHub Actions, a setup PR, a GitHub review and opened + synchronize', () => {
    // AC-011 / AC-013 defaults: a minimal request is complete, with `reopened` off.
    expect(CiExportInput.parse({ repo: REPO })).toEqual({
      repo: REPO,
      target: 'gha',
      action: 'open_pr',
      post_as: 'github_review',
      triggers: ['opened', 'synchronize'],
    });
    // The preview applies the same publishing and event defaults.
    expect(CiPreviewInput.parse({ repo: REPO })).toEqual({
      repo: REPO,
      post_as: 'github_review',
      triggers: ['opened', 'synchronize'],
    });
  });

  it.each(['circle', 'jenkins', 'cli', 'gitlab'])('AC-002: rejects the target %s', (target) => {
    const parsed = CiExportInput.safeParse({ repo: REPO, target });

    // GitHub Actions is the only target that can be exported to.
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(['target']);
  });

  it.each([
    ['preview', CiPreviewInput],
    ['export', CiExportInput],
  ] as const)('AC-012: %s rejects an empty or unknown event list', (_l, schema) => {
    // A workflow with no event would never run.
    expect(schema.safeParse({ repo: REPO, triggers: [] }).success).toBe(false);
    // Only pull_request activity types are selectable; pull_request_target is not one.
    expect(schema.safeParse({ repo: REPO, triggers: ['pull_request_target'] }).success).toBe(false);
    // A single chosen event is enough.
    expect(schema.safeParse({ repo: REPO, triggers: ['reopened'] }).success).toBe(true);
  });

  it('rejects a missing repository, an unknown publishing option and an unknown delivery', () => {
    // The target repository is required.
    expect(CiExportInput.safeParse({ repo: '' }).success).toBe(false);
    expect(CiExportInput.safeParse({}).success).toBe(false);
    // AC-013: three publishing options only.
    expect(CiExportInput.safeParse({ repo: REPO, post_as: 'slack' }).success).toBe(false);
    // Delivery is a PR or a zip.
    expect(CiExportInput.safeParse({ repo: REPO, action: 'push' }).success).toBe(false);
  });

  it('limits the edited workflow text', () => {
    const at = (n: number) => CiExportInput.safeParse({ repo: REPO, workflow: 'a'.repeat(n) }).success;

    // The limit itself is accepted and one more character is not.
    expect(at(CI_WORKFLOW_MAX_CHARS)).toBe(true);
    expect(at(CI_WORKFLOW_MAX_CHARS + 1)).toBe(false);
  });
});

const ARTIFACT = {
  agent: 'Security Reviewer',
  agent_slug: 'security-reviewer',
  repo: REPO,
  pr_number: 12,
  head_sha: 'a'.repeat(40),
  workflow_run_id: 501,
  run_attempt: 1,
  verdict: 'request_changes',
  findings_count: 3,
  critical: 1,
  warning: 1,
  suggestion: 1,
  blockers: 1,
  model: 'openai/gpt-4.1',
  tokens_in: 1200,
  tokens_out: 300,
  cost_usd: 0.012,
  duration_ms: 4200,
};

describe('CiResultArtifact (C-04)', () => {
  it('accepts a complete result, with unknown tokens and cost as null', () => {
    // What the runner writes is storable.
    expect(CiResultArtifact.parse(ARTIFACT)).toEqual(ARTIFACT);
    // A provider that reports no usage still yields a valid result.
    expect(
      CiResultArtifact.safeParse({ ...ARTIFACT, tokens_in: null, tokens_out: null, cost_usd: null })
        .success,
    ).toBe(true);
  });

  it.each(Object.keys(ARTIFACT))('AC-064: a result without "%s" is invalid', (key) => {
    const { [key as keyof typeof ARTIFACT]: _omitted, ...partial } = ARTIFACT;

    // Identity fields, the verdict and the per-severity counts are all required.
    expect(CiResultArtifact.safeParse(partial).success).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    ['a slug that walks out of its folder', { agent_slug: '../sec' }],
    ['a slug over 64 characters', { agent_slug: 'a'.repeat(65) }],
    ['a shortened commit SHA', { head_sha: 'a'.repeat(7) }],
    ['a non-hex commit SHA', { head_sha: 'z'.repeat(40) }],
    ['PR number 0', { pr_number: 0 }],
    ['a fractional run id', { workflow_run_id: 1.5 }],
    ['attempt 0', { run_attempt: 0 }],
    ['an unknown verdict', { verdict: 'merge' }],
    ['a negative count', { critical: -1 }],
    ['an absurd count', { findings_count: 100_001 }],
    ['tokens past int4', { tokens_in: 2_147_483_648 }],
    ['a duration past int4', { duration_ms: 2_147_483_648 }],
    ['a negative cost', { cost_usd: -0.01 }],
    ['a number sent as text', { blockers: '1' }],
    ['an oversized agent name', { agent: 'a'.repeat(201) }],
    ['an empty model', { model: '' }],
  ])('AC-064: a result with %s is invalid', (_label, patch) => {
    // The artifact is untrusted input: it is refused rather than stored.
    expect(CiResultArtifact.safeParse({ ...ARTIFACT, ...patch }).success).toBe(false);
  });
});

describe('CiRunsQuery (AC-083)', () => {
  it('accepts no filter and every filter, reading the period from the query string', () => {
    // All filters are optional.
    expect(CiRunsQuery.parse({})).toEqual({});
    // Query values arrive as text; the period becomes a number.
    expect(
      CiRunsQuery.parse({ days: '7', agent_id: UUID, repo: REPO, status: 'no_findings', installation_id: UUID }),
    ).toEqual({ days: 7, agent_id: UUID, repo: REPO, status: 'no_findings', installation_id: UUID });
  });

  it.each<[string, Record<string, string>]>([
    ['a zero period', { days: '0' }],
    ['a period over a year', { days: '366' }],
    ['a non-numeric period', { days: 'week' }],
    ['a fractional period', { days: '1.5' }],
    ['an agent id that is not a uuid', { agent_id: 'sec' }],
    ['an installation id that is not a uuid', { installation_id: '1' }],
    ['an unknown status', { status: 'done' }],
  ])('rejects %s', (_label, query) => {
    // A bad filter is an error, not a silently unfiltered list.
    expect(CiRunsQuery.safeParse(query).success).toBe(false);
  });
});
