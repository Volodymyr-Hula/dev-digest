import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';

/** finding id → id of the memory entry learned from it (findings without one are absent). */
export async function memoryIdsByFinding(
  db: Db,
  findingIds: string[],
): Promise<Map<string, string>> {
  if (findingIds.length === 0) return new Map();
  const rows = await db
    .select({ id: t.memory.id, findingId: t.memory.sourceFindingId })
    .from(t.memory)
    .where(inArray(t.memory.sourceFindingId, findingIds));
  return new Map(rows.map((r) => [r.findingId!, r.id]));
}

/** A memory entry learned from one finding. */
export interface LearnedMemory {
  workspaceId: string;
  repoId: string;
  content: string;
  confidence: number;
  sources: { pr: number; context: string }[];
  sourceFindingId: string;
}

/**
 * Store the entry of a finding unless it already has one; returns the id of the
 * entry that is stored. Safe when two calls run at once: the unique index on
 * `source_finding_id` lets one insert win.
 */
export async function learnFromFinding(db: Db, values: LearnedMemory): Promise<string> {
  const [inserted] = await db
    .insert(t.memory)
    .values({ ...values, scope: 'repo', kind: 'learning' })
    .onConflictDoNothing({ target: t.memory.sourceFindingId })
    .returning({ id: t.memory.id });
  if (inserted) return inserted.id;
  const [existing] = await db
    .select({ id: t.memory.id })
    .from(t.memory)
    .where(eq(t.memory.sourceFindingId, values.sourceFindingId));
  return existing!.id;
}
