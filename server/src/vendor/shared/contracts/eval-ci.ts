import { z } from 'zod';
import { Verdict, Finding } from './findings.js';
import { Conformance, Provider, CiFailOn } from './knowledge.js';

/**
 * A4 — CI / Compose / Conformance API contracts (L06).
 *
 * These EXTEND the barrel; they do not modify existing contract files. The base
 * `Conformance` lives in `knowledge.ts`; here we add the *API-facing*
 * request/response shapes (records persisted in `composed_reviews`,
 * `ci_installations`, `ci_runs`, `conformance_checks`). Evals live in `eval.ts`.
 */

// ===========================================================================
// Compose Review
// ===========================================================================

export const ComposeReviewInput = z.object({
  /** Finding ids to fold into the draft (optional — body may be hand-written). */
  finding_ids: z.array(z.string()).default([]),
  /** Editable markdown body. If omitted, the server composes one from findings. */
  body: z.string().nullish(),
  verdict: Verdict.default('comment'),
  /** When true, attach selected findings as inline comments (path+line+body). */
  inline_comments: z.boolean().default(false),
});
export type ComposeReviewInput = z.infer<typeof ComposeReviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type ComposeReviewInputBody = z.input<typeof ComposeReviewInput>;

/** A persisted composed review (mirrors the `composed_reviews` row). */
export const ComposedReview = z.object({
  id: z.string(),
  pr_id: z.string(),
  body: z.string(),
  verdict: Verdict.nullable(),
  posted_at: z.string().nullable(),
  github_review_id: z.string().nullable(),
});
export type ComposedReview = z.infer<typeof ComposedReview>;

/** A preview (no GitHub side-effect) of what would be posted. */
export const ComposeReviewPreview = z.object({
  body: z.string(),
  verdict: Verdict,
  inline_comments: z.array(
    z.object({ path: z.string(), line: z.number().int(), body: z.string() }),
  ),
});
export type ComposeReviewPreview = z.infer<typeof ComposeReviewPreview>;

// ===========================================================================
// Export-to-CI + CI Runs
// ===========================================================================

export const CiTarget = z.enum(['gha', 'circle', 'jenkins', 'cli']);
export type CiTarget = z.infer<typeof CiTarget>;

/** `pull_request` activity types the exported workflow may react to. */
export const CiTrigger = z.enum(['opened', 'synchronize', 'reopened']);
export type CiTrigger = z.infer<typeof CiTrigger>;

/** How the runner publishes a finished review. */
export const CiPostAs = z.enum(['github_review', 'pr_comment', 'none']);
export type CiPostAs = z.infer<typeof CiPostAs>;

/** pending = exported; active = the agent's manifest is on the default branch. */
export const CiInstallationState = z.enum(['pending', 'active']);
export type CiInstallationState = z.infer<typeof CiInstallationState>;

export const CI_WORKFLOW_MAX_CHARS = 65_536;

/** One generated file of the CI bundle. */
export const CiFile = z.object({
  path: z.string(),
  /** null = shown by size only (the runner). */
  contents: z.string().nullable(),
  /** UTF-8 bytes. */
  size: z.number().int().nonnegative(),
  editable: z.boolean().default(false),
});
export type CiFile = z.infer<typeof CiFile>;

/**
 * AgentManifest — the agent contract shared by the studio and the CI runner.
 *
 * The studio (`CiService.agentYaml`) WRITES this shape to
 * `.devdigest/agents/<slug>.yaml`; the agent-runner READS it. Keeping one Zod
 * schema for both ends guarantees the formats never drift. `skills` are slugs
 * resolved to `.devdigest/skills/<slug>.md`.
 */
export const AgentManifest = z.object({
  name: z.string().min(1),
  provider: Provider.default('openrouter'),
  model: z.string().min(1),
  system_prompt: z.string(),
  // Tolerate both a missing key and an explicit `null` (YAML `skills:` with no
  // value parses to null, which `.default([])` does NOT catch) — normalize both
  // to an empty array so manifests without skills validate cleanly.
  skills: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  strategy: z.enum(['auto', 'single-pass', 'map-reduce']).default('auto'),
  // CI gate policy (see CiFailOn) — when the posted review should BLOCK
  // (REQUEST_CHANGES + fail the check) vs just comment. Default: block on critical.
  ci_fail_on: CiFailOn.default('critical'),
});
export type AgentManifest = z.infer<typeof AgentManifest>;
/** Caller-facing input type — `.default()` fields stay optional. */
export type AgentManifestInput = z.input<typeof AgentManifest>;

/** Request body for `POST /agents/:id/ci/preview`. */
export const CiPreviewInput = z.object({
  /** "owner/name" of an imported repository. */
  repo: z.string().min(1),
  post_as: CiPostAs.default('github_review'),
  triggers: z.array(CiTrigger).min(1).default(['opened', 'synchronize']),
});
export type CiPreviewInput = z.infer<typeof CiPreviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type CiPreviewInputBody = z.input<typeof CiPreviewInput>;

/** Response of `POST /agents/:id/ci/preview`. */
export const CiPreview = z.object({
  slug: z.string(),
  files: z.array(CiFile),
  /** The default branch's workflow is not the one last exported; null = GitHub could not be read. */
  workflow_differs: z.boolean().nullable(),
});
export type CiPreview = z.infer<typeof CiPreview>;

/** Request body for `POST /agents/:id/export-ci`. */
export const CiExportInput = CiPreviewInput.extend({
  target: z.literal('gha').default('gha'),
  /** "open_pr" opens or updates the setup PR; "files" returns the same files as a zip. */
  action: z.enum(['open_pr', 'files']).default('open_pr'),
  /** Omitted = the repository's default branch; any other branch is rejected. */
  base: z.string().min(1).optional(),
  /** The workflow text, only when the user edited it. */
  workflow: z.string().max(CI_WORKFLOW_MAX_CHARS).optional(),
});
export type CiExportInput = z.infer<typeof CiExportInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type CiExportInputBody = z.input<typeof CiExportInput>;

export const CiRunStatus = z.enum(['succeeded', 'failed', 'no_findings', 'running']);
export type CiRunStatus = z.infer<typeof CiRunStatus>;

/** A persisted CI installation: one agent exported to one repository. */
export const CiInstallation = z.object({
  id: z.string(),
  agent_id: z.string(),
  repo: z.string(),
  target_type: CiTarget,
  installed_at: z.string(),
  state: CiInstallationState,
  slug: z.string(),
  agent_version: z.number().int(),
  workflow_version: z.number().int(),
  triggers: z.array(CiTrigger),
  post_as: CiPostAs,
  /** The last setup PR; null for a zip export. */
  pr_url: z.string().nullable(),
  /** The bundle generated from the current agent differs from the exported one. */
  outdated: z.boolean(),
  last_run: z.object({ status: CiRunStatus, ran_at: z.string().nullable() }).nullable(),
});
export type CiInstallation = z.infer<typeof CiInstallation>;

/** Response of `POST /agents/:id/export-ci`. */
export const CiExport = z.object({
  installation: CiInstallation,
  files: z.array(CiFile),
  pr_url: z.string().nullable(),
  /** Only for `action: 'files'`. */
  zip_base64: z.string().nullable(),
});
export type CiExport = z.infer<typeof CiExport>;

/** A CI run row (mirrors `ci_runs`), read from GitHub by a sync. */
export const CiRun = z.object({
  id: z.string(),
  ci_installation_id: z.string().nullable(),
  repo: z.string(),
  /** Set only when the PR is imported in DevDigest. */
  repo_id: z.string().nullable(),
  pr_number: z.number().int().nullable(),
  head_sha: z.string().nullable(),
  agent_id: z.string().nullable(),
  agent: z.string(),
  status: CiRunStatus,
  verdict: Verdict.nullable(),
  failure_reason: z.string().nullable(),
  findings_count: z.number().int().nullable(),
  critical: z.number().int().nullable(),
  warning: z.number().int().nullable(),
  suggestion: z.number().int().nullable(),
  blockers: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  duration_s: z.number().nullable(),
  ran_at: z.string().nullable(),
  /** The GitHub job. */
  github_url: z.string().nullable(),
  source: z.literal('ci'),
});
export type CiRun = z.infer<typeof CiRun>;

/** Query of `GET /ci-runs`. */
export const CiRunsQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).optional(),
  agent_id: z.string().uuid().optional(),
  repo: z.string().optional(),
  status: CiRunStatus.optional(),
  installation_id: z.string().uuid().optional(),
});
export type CiRunsQuery = z.infer<typeof CiRunsQuery>;

/** Response of `POST /ci-runs/sync`. */
export const CiSyncResult = z.object({
  runs_stored: z.number().int(),
  failed: z.array(z.object({ repo: z.string(), reason: z.string() })),
});
export type CiSyncResult = z.infer<typeof CiSyncResult>;

const ciFindingCount = z.number().int().min(0).max(100_000);
/** Largest Postgres `int4`: a bigger value could not be stored. */
const ciInt4 = z.number().int().nonnegative().max(2_147_483_647);

/**
 * `devdigest-result.json`, written by the agent-runner and uploaded as an
 * Actions artifact. UNTRUSTED when read back: the sync checks the identity
 * fields against GitHub's own data before storing anything.
 */
export const CiResultArtifact = z.object({
  agent: z.string().min(1).max(200),
  agent_slug: z.string().regex(/^[a-z0-9-]{1,64}$/),
  repo: z.string().max(200),
  pr_number: z.number().int().positive(),
  head_sha: z.string().regex(/^[0-9a-f]{40}$/),
  workflow_run_id: z.number().int().positive(),
  run_attempt: z.number().int().positive(),
  verdict: Verdict,
  findings_count: ciFindingCount,
  critical: ciFindingCount,
  warning: ciFindingCount,
  suggestion: ciFindingCount,
  blockers: ciFindingCount,
  model: z.string().min(1).max(200),
  tokens_in: ciInt4.nullable(),
  tokens_out: ciInt4.nullable(),
  cost_usd: z.number().nonnegative().nullable(),
  duration_ms: ciInt4,
  version: z.string().max(40).nullish(),
});
export type CiResultArtifact = z.infer<typeof CiResultArtifact>;

// ===========================================================================
// Conformance (PRD ↔ PR) — API record (the analysis shape is `Conformance`)
// ===========================================================================

/** Request body for `POST /pulls/:id/conformance`. */
export const ConformanceInput = z.object({
  /** Spec path/id to compare against; if omitted, the first available spec. */
  spec: z.string().nullish(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']).nullish(),
  model: z.string().nullish(),
});
export type ConformanceInput = z.infer<typeof ConformanceInput>;

/** A persisted conformance check (mirrors `conformance_checks` + the report). */
export const ConformanceReport = z.object({
  id: z.string(),
  pr_id: z.string(),
  report: Conformance,
});
export type ConformanceReport = z.infer<typeof ConformanceReport>;

// ===========================================================================
// Hooks (Secret-Leak + Phantom-API detectors) — emit grounding-exempt findings
// ===========================================================================

export const HookKind = z.enum(['secret_leak', 'phantom']);
export type HookKind = z.infer<typeof HookKind>;

/** Result of running the built-in detectors over a PR. */
export const HookScanResult = z.object({
  pr_id: z.string(),
  review_id: z.string().nullable(),
  findings: z.array(Finding),
});
export type HookScanResult = z.infer<typeof HookScanResult>;
