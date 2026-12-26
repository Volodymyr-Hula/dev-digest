/** How many of an agent's latest successful runs an estimate averages. */
export const ESTIMATE_SAMPLE_SIZE = 10;

/** Column name when neither the run nor the agents table has one. */
export const UNKNOWN_AGENT_NAME = 'Unknown agent';

/** Higher is worse. */
export const SEVERITY_RANK = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 } as const;
