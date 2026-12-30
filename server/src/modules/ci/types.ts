import type { AgentRow, SkillRow } from '../../db/rows.js';

/** The built agent-runner as it is exported to a target repository. */
export interface RunnerBundle {
  /** `dist/index.js`. */
  script: string;
  /** The package.json placed next to it (module type only). */
  packageJson: string;
  /** UTF-8 bytes of `script`. */
  size: number;
  /** SHA-256 over both files. */
  hash: string;
}

/**
 * Server-local port of the ci module: the runner built in this checkout.
 * Implemented by `adapters/runner-bundle`; null = `agent-runner` is not built.
 */
export interface RunnerBundleSource {
  read(): Promise<RunnerBundle | null>;
}

/** The agent reads the ci services need; `container.agentsRepo` satisfies it structurally. */
export interface CiAgentReads {
  getById(workspaceId: string, id: string): Promise<AgentRow | undefined>;
  /** Skills by name — the order the studio prompt uses. */
  linkedSkills(agentId: string): Promise<{ skill: SkillRow }[]>;
}

/** Pino-like logger; log objects never carry tokens or artifact text. */
export interface CiLogger {
  info(obj: Record<string, unknown>, msg?: string): void;
}
