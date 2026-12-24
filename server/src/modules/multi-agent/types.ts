import type { AgentRunRow, FindingRow, PullRow } from '../../db/rows.js';

/** A multi-agent run with the PR fields its response shows. */
export interface MultiAgentRunRecord {
  id: string;
  prId: string;
  ranAt: Date;
  prNumber: number;
  prTitle: string;
  headSha: string;
}

/** One agent run of a multi-agent run. */
export interface AgentRunRecord {
  run: AgentRunRow;
  /** The agent's name today; null once the agent is deleted. */
  currentAgentName: string | null;
}

/** The review an agent run produced, with its findings. */
export interface RunReviewRecord {
  runId: string;
  verdict: string | null;
  summary: string | null;
  score: number | null;
  findings: FindingRow[];
}

/** Raw aggregates of one agent's latest successful runs. */
export interface EstimateRecord {
  agentId: string;
  avgDurationMs: number | null;
  avgCostUsd: number | null;
  sampleSize: number;
}

/** The reads owned by the reviews domain; `ReviewRepository` satisfies it structurally. */
export interface MultiAgentReads {
  getPull(workspaceId: string, prId: string): Promise<PullRow | undefined>;
  evalCaseIdsByFinding(findingIds: string[]): Promise<Map<string, string>>;
  memoryIdsByFinding(findingIds: string[]): Promise<Map<string, string>>;
}
