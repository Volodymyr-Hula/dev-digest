import { wrapUntrusted } from '@devdigest/reviewer-core';

/** The skill fields the prompt renderer needs (a subset of the skills row). */
export interface PromptSkill {
  id: string;
  name: string;
  body: string;
  version: number;
  enabled: boolean;
  trusted: boolean;
}

/**
 * Render an agent's linked skills for the review prompt's `## Skills / rules`
 * section. Globally disabled skills are skipped; the rest keep the caller's
 * order (by name). Each is `### <name>\n<body>`; an untrusted skill's text is
 * delimiter-wrapped as DATA (`wrapUntrusted`) so it cannot act as instructions.
 */
export function renderSkillsForPrompt(skills: readonly PromptSkill[]): {
  texts: string[];
  used: { skill_id: string; name: string; version: number }[];
} {
  const active = skills.filter((s) => s.enabled);
  return {
    texts: active.map((s) => {
      const text = `### ${s.name}\n${s.body.trim()}`;
      return s.trusted ? text : wrapUntrusted(`skill-${s.name}`, text);
    }),
    used: active.map((s) => ({ skill_id: s.id, name: s.name, version: s.version })),
  };
}
