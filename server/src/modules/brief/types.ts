import type {
  BlastRadius,
  BriefMissingInput,
  ChatMessage,
  FeatureModelChoice,
  Intent,
  LLMProvider,
  PrIntent,
  Provider,
  SmartDiff,
  SmartDiffRole,
} from '@devdigest/shared';
import type { RepoRow } from '../../db/rows.js';
import type { BriefRepository } from './repository.js';

/** The slice of `Tokenizer` the module needs; the container's tokenizer satisfies it. */
export interface BriefTokenizer {
  count(text: string): number;
  head(text: string, max: number): string;
}

/** Pino-like logger (`req.log`); log objects never carry PR, doc or model text. */
export interface BriefLogger {
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
}

/** One changed file as the model sees it: path, role and line counts. Deliberately has no patch field. */
export interface BriefFileInput {
  path: string;
  role: SmartDiffRole;
  additions: number;
  deletions: number;
}

/** An attached spec document (Project Context). */
export interface BriefSpecDoc {
  path: string;
  content: string;
}

/** Everything the prompt is built from (and nothing else). */
export interface BriefInputs {
  title: string;
  /** PR description; empty string when the PR has none. */
  description: string;
  intent: Intent | null;
  blast: BlastRadius | null;
  files: BriefFileInput[];
  specs: BriefSpecDoc[];
}

/** What was cut from each part to fit the caps and the total budget. */
export interface BriefTruncation {
  /** Spec docs left out or cut (partial docs count too). */
  specs: number;
  /** Blast callers left out. */
  callers: number;
  /** Changed files left out. */
  files: number;
  /** Description tokens left out. */
  description: number;
}

export interface BuiltBriefPrompt {
  messages: ChatMessage[];
  inputTokens: number;
  truncated: BriefTruncation;
  /** Blast caller files that were actually sent (they extend the allowed ref paths). */
  callerPaths: string[];
}

/** A parsed `path` | `path:line` | `path:start-end` reference. */
export interface ParsedFileRef {
  path: string;
  line: number | null;
  end: number | null;
}

// ---- ports (narrow reads; the Container wires its services behind them) -----

export interface IntentReads {
  get(workspaceId: string, prId: string): Promise<PrIntent | null>;
}

export interface BlastReads {
  getBlast(workspaceId: string, prId: string): Promise<BlastRadius>;
}

export interface SmartDiffReads {
  get(workspaceId: string, prId: string): Promise<SmartDiff>;
}

/** Attached spec documents of one enabled agent (merged with the docs its skills carry). */
export type SpecSource = (input: {
  workspaceId: string;
  agentId: string;
  repo: RepoRow;
}) => Promise<{ docs: BriefSpecDoc[] }>;

export interface BriefServiceDeps {
  repo: BriefRepository;
  intent: IntentReads;
  blast: BlastReads;
  smartDiff: SmartDiffReads;
  /** Enabled agents of the workspace, already sorted by name then id. */
  enabledAgentIds: (workspaceId: string) => Promise<string[]>;
  specs: SpecSource;
  /** Lazy: throws `ConfigError` when the provider has no key. */
  llm: (provider: Provider) => Promise<LLMProvider>;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  tokenizer: BriefTokenizer;
  /** Millisecond clock (tests inject one). */
  now?: () => number;
  /** Generation timeout; tests shorten it. */
  timeoutMs?: number;
}

export type { BriefMissingInput };
