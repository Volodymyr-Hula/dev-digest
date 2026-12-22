import type {
  EvalExpectation,
  EvalInputMeta,
  EvalRunConfig,
  EvalTrial,
  LLMProvider,
} from '@devdigest/shared';
import type {
  EvalCaseRow,
  EvalCaseSnapshot,
  EvalRunResultRow,
  EvalRunRow,
  FindingRow,
  PullRow,
} from '../../db/rows.js';

export type { EvalCaseRow, EvalCaseSnapshot };

/** The content of a case: what a run depends on. Name, notes and status are not content. */
export interface CaseContent {
  input_diff: string;
  input_meta: EvalInputMeta;
  expected_output: EvalExpectation;
}

/** Scalar columns of a run plus the agent's current name; never the snapshot or the config. */
export type RunSummaryRow = Omit<
  EvalRunRow,
  'config' | 'snapshot' | 'skillsHash' | 'datasetFingerprint' | 'workspaceId' | 'tp' | 'fp' | 'fn'
> & { agentName: string };

/** A result row without its trial details. */
export type ResultSummaryRow = Omit<EvalRunResultRow, 'id' | 'trials'>;

/** The newest result of a case, with the kind of run that produced it. */
export type LastResultRow = ResultSummaryRow & { kind: EvalRunRow['kind'] };

/** The newest result of a case with its trials and the content it was computed from. */
export interface FullResultRow {
  result: Omit<EvalRunResultRow, 'id'>;
  kind: EvalRunRow['kind'];
  snapshot: EvalCaseSnapshot;
}

/** A case row without its diff (a list could be 20 MB). */
export type CaseSummaryRow = Omit<EvalCaseRow, 'inputDiff' | 'inputMeta' | 'inputFiles' | 'notes'>;

/** Counts of one scored case, or pooled over several. */
export interface ScoreCounts {
  tp: number;
  fp: number;
  fn: number;
  unlabelled: number;
  /** Findings kept / dropped by the grounding gate. */
  kept: number;
  dropped: number;
}

/** Everything the executor reads. It never goes back to the case, the skill or the agent. */
export interface RunExecutionInput {
  id: string;
  agentId: string;
  kind: EvalRunRow['kind'];
  trials: number;
  ranAt: Date;
  config: EvalRunConfig;
  snapshot: EvalCaseSnapshot[];
}

export interface NewResult extends ScoreCounts {
  runId: string;
  caseId: string;
  caseName: string;
  contentHash: string;
  status: EvalRunResultRow['status'];
  trials: EvalTrial[];
  error: string | null;
  durationMs: number;
  costUsd: number | null;
}

export interface RunTotals {
  status: 'completed' | 'partial' | 'failed';
  tp: number;
  fp: number;
  fn: number;
  invalidCitations: number;
  unlabelled: number;
  casesPassed: number;
  casesScored: number;
  casesErrored: number;
  recall: number | null;
  precision: number | null;
  citationAccuracy: number | null;
  costUsd: number | null;
  error: string | null;
}

/** The slice of `reviewRepo` the module needs (the container's instance satisfies it). */
export interface EvalReviewReads {
  findingContext(
    findingId: string,
  ): Promise<{ finding: FindingRow; review: { agentId: string | null }; pull: PullRow } | undefined>;
  getPrFiles(prId: string): Promise<{ path: string; patch: string | null }[]>;
}

/** Lazy: throws `ConfigError` when the provider has no key. */
export type EvalLlmResolver = (provider: string) => Promise<LLMProvider>;

/** Pino-like logger; log objects never carry diffs, prompts or model output. */
export interface EvalLogger {
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
}
