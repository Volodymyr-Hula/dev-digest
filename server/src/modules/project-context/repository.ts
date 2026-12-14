import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { InheritedRow, UsageRow } from './types.js';

/**
 * Project-context data access. Owns `agent_context_docs` and `skill_context_docs`.
 * Attaching a document never touches `agents` / `skills` rows, so their
 * `version` stays as it is (AC-024, AC-052).
 */
export class ProjectContextRepository {
  constructor(private readonly db: Db) {}

  async agentInWorkspace(workspaceId: string, agentId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(and(eq(t.agents.id, agentId), eq(t.agents.workspaceId, workspaceId)))
      .limit(1);
    return rows.length > 0;
  }

  async skillInWorkspace(workspaceId: string, skillId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(and(eq(t.skills.id, skillId), eq(t.skills.workspaceId, workspaceId)))
      .limit(1);
    return rows.length > 0;
  }

  async agentPaths(agentId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.agentContextDocs.path })
      .from(t.agentContextDocs)
      .where(eq(t.agentContextDocs.agentId, agentId))
      .orderBy(asc(t.agentContextDocs.position));
    return rows.map((r) => r.path);
  }

  async skillPaths(skillId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .where(eq(t.skillContextDocs.skillId, skillId))
      .orderBy(asc(t.skillContextDocs.position));
    return rows.map((r) => r.path);
  }

  /** Replace the agent's whole ordered list in one transaction (`position` = index). */
  async replaceAgentPaths(agentId: string, paths: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, agentId));
      if (paths.length === 0) return;
      await tx
        .insert(t.agentContextDocs)
        .values(paths.map((path, position) => ({ agentId, position, path })));
    });
  }

  async replaceSkillPaths(skillId: string, paths: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(t.skillContextDocs).where(eq(t.skillContextDocs.skillId, skillId));
      if (paths.length === 0) return;
      await tx
        .insert(t.skillContextDocs)
        .values(paths.map((path, position) => ({ skillId, position, path })));
    });
  }

  /**
   * Docs attached to the agent's enabled linked skills, ordered by skill name then
   * position — the same order skills reach the prompt (`agents/repository.ts`
   * `linkedSkills`, `reviews/helpers.ts` enabled filter).
   */
  async inheritedForAgent(agentId: string): Promise<InheritedRow[]> {
    return this.db
      .select({
        skillId: t.skills.id,
        skillName: t.skills.name,
        path: t.skillContextDocs.path,
        position: t.skillContextDocs.position,
      })
      .from(t.agentSkills)
      .innerJoin(t.skills, and(eq(t.agentSkills.skillId, t.skills.id), eq(t.skills.enabled, true)))
      .innerJoin(t.skillContextDocs, eq(t.skillContextDocs.skillId, t.skills.id))
      .where(eq(t.agentSkills.agentId, agentId))
      .orderBy(asc(t.skills.name), asc(t.skillContextDocs.position));
  }

  /** Every use of an attached path in the workspace; an agent may repeat per path. */
  async usage(workspaceId: string): Promise<UsageRow[]> {
    const [direct, skills, inherited] = await Promise.all([
      this.db
        .select({ path: t.agentContextDocs.path, id: t.agents.id, name: t.agents.name })
        .from(t.agentContextDocs)
        .innerJoin(t.agents, eq(t.agentContextDocs.agentId, t.agents.id))
        .where(eq(t.agents.workspaceId, workspaceId)),
      this.db
        .select({ path: t.skillContextDocs.path, id: t.skills.id, name: t.skills.name })
        .from(t.skillContextDocs)
        .innerJoin(t.skills, eq(t.skillContextDocs.skillId, t.skills.id))
        .where(eq(t.skills.workspaceId, workspaceId)),
      this.db
        .select({ path: t.skillContextDocs.path, id: t.agents.id, name: t.agents.name })
        .from(t.skillContextDocs)
        .innerJoin(t.skills, and(eq(t.skillContextDocs.skillId, t.skills.id), eq(t.skills.enabled, true)))
        .innerJoin(t.agentSkills, eq(t.agentSkills.skillId, t.skills.id))
        .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
        .where(eq(t.agents.workspaceId, workspaceId)),
    ]);
    return [
      ...[...direct, ...inherited].map((r) => ({ ...r, kind: 'agent' as const })),
      ...skills.map((r) => ({ ...r, kind: 'skill' as const })),
    ];
  }
}
