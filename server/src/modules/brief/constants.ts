import type { SmartDiffRole } from '@devdigest/shared';

/** Name of the structured-output schema the model is asked to fill (`PrBriefGenerated`). */
export const BRIEF_SCHEMA_NAME = 'PrBriefGenerated';

/** The whole generation (input gathering + the model call) must finish within this. */
export const BRIEF_TIMEOUT_MS = 90_000;

/** Output cap of the single model request. */
export const BRIEF_MAX_OUTPUT_TOKENS = 2000;

/** Reprompts the provider adapter may do inside the one `completeStructured` call. */
export const BRIEF_MAX_RETRIES = 1;

/** Input budget in tokens (system prompt and instructions take what the parts leave of `total`), and item caps. */
export const INPUT_BUDGET = {
  total: 12_000,
  specs: 6_000,
  description: 1_500,
  files: 150,
  callers: 100,
  intent: 800,
} as const;

/** Stored output caps (extra items are cut in model order). */
export const OUTPUT_CAPS = { risks: 8, focus: 10 } as const;

/** Longest failure text kept on a failed `agent_runs` row. */
export const MAX_RUN_ERROR_CHARS = 500;

/** PR title is cut to this many characters before it is sent. */
export const TITLE_MAX_CHARS = 300;

/** A spec doc that only partly fits the specs budget is included only when at least this many tokens remain. */
export const MIN_PARTIAL_DOC_TOKENS = 200;

/** Slack left when the description is cut to fit the total budget (wrapper and marker overhead). */
export const TRIM_SLACK_TOKENS = 20;

/** File roles in the order their files are dropped when the list is over a cap or the budget. */
export const FILE_DROP_ORDER: readonly SmartDiffRole[] = ['boilerplate', 'docs', 'tests', 'wiring', 'core'];

/** Stable timeout message (also stored as the failed run's error). */
export const BRIEF_TIMEOUT_MESSAGE = 'Brief generation timed out after 90 s';
