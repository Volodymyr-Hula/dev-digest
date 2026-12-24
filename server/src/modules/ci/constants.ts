/** Fixed names of the Export-to-CI protocol (workflow ↔ runner ↔ sync, SPEC-06). */

/** The only branch exported files are ever committed to (AC-025). */
export const CI_BRANCH = 'devdigest/ci';
export const CI_PR_TITLE = 'Add DevDigest CI review';

export const WORKFLOW_FILE = 'devdigest-review.yml';
export const WORKFLOW_PATH = `.github/workflows/${WORKFLOW_FILE}`;
export const MEMORY_PATH = '.devdigest/memory.jsonl';
export const RUNNER_PATH = '.devdigest/runner/index.js';
/** Pins the module type of the runner, whatever the target repository's root package.json says. */
export const RUNNER_PACKAGE_PATH = '.devdigest/runner/package.json';

export const manifestPath = (slug: string): string => `.devdigest/agents/${slug}.yaml`;
export const skillPath = (fileSlug: string): string => `.devdigest/skills/${fileSlug}.md`;

/** Bump when the generated workflow changes: every older installation becomes "Outdated". */
export const WORKFLOW_VERSION = 1;

export const jobId = (slug: string): string => `review-${slug}`;
/** The check name a user makes required; must stay the same across exports (AC-056). */
export const jobName = (slug: string): string => `DevDigest review (${slug})`;
export const UPLOAD_STEP_NAME = 'Upload DevDigest result';
/** v4 artifacts are immutable, so the attempt is part of the name. */
export const artifactName = (slug: string, attempt: number | string): string =>
  `devdigest-result-${slug}-${attempt}`;
export const RESULT_FILE = 'devdigest-result.json';

export const MODEL_KEY_SECRET = 'OPENROUTER_API_KEY';

/** NFR-03: compressed artifact and uncompressed result file. */
export const MAX_ARTIFACT_BYTES = 1_048_576;
export const MAX_RESULT_BYTES = 65_536;

/** NFR-04. */
export const RUNS_PAGE_SIZE = 50;
export const MAX_RUN_PAGES = 5;
export const MAX_SETTLED_RUNS = 300;

export const MAX_LISTED_RUNS = 500;
/** GitHub's error text is cut to this before it reaches a response or a log. */
export const MAX_GITHUB_ERROR_CHARS = 300;

/** Reasons stored with a failed run. */
export const REASON_UNVERIFIED = 'unverified result';
export const REASON_INVALID = 'invalid result';
export const REASON_UNAVAILABLE = 'result unavailable';
export const REASON_AGENT_DELETED = 'agent deleted';

export const SLUG_MAX = 64;
export const DEVDIGEST_RESULT_ENV_PATH = `\${{ runner.temp }}/${RESULT_FILE}`;

/** Actions of the generated workflow, pinned to a commit; the version stays as a comment (NFR-02). */
export const ACTION_CHECKOUT = { ref: 'actions/checkout@df4cb1c069e1874edd31b4311f1884172cec0e10', version: 'v6.0.3' };
export const ACTION_SETUP_NODE = { ref: 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38', version: 'v6.5.0' };
export const ACTION_UPLOAD_ARTIFACT = { ref: 'actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f', version: 'v6.0.0' };
