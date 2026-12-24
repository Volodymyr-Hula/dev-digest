import { stringify } from 'yaml';
import type { AgentManifestInput } from '@devdigest/shared';
import type { AgentRow } from '../../db/rows.js';

/** `.devdigest/agents/<slug>.yaml`: what the runner reads with the `AgentManifest` contract. */
export function agentManifestYaml(agent: AgentRow, skillFileSlugs: string[]): string {
  const manifest: AgentManifestInput = {
    name: agent.name,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.systemPrompt,
    skills: skillFileSlugs,
    strategy: agent.strategy,
    ci_fail_on: agent.ciFailOn,
  };
  // No folding: the prompt must reach the runner character for character.
  return stringify(manifest, { lineWidth: 0 });
}
