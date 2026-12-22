import { createHash } from 'node:crypto';
import type { EvalRunSkill } from '@devdigest/shared';
import type { CaseContent } from './types.js';

const sha256 = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Identity of a case's content. Arrays (not objects) keep the field order
 * fixed; a missing title or body equals an empty one.
 */
export function caseContentHash(content: CaseContent): string {
  const e = content.expected_output;
  return sha256([
    content.input_diff,
    content.input_meta.title ?? '',
    content.input_meta.body ?? '',
    'whole_diff' in e ? [e.type, 'whole_diff'] : [e.type, e.file, e.start_line, e.end_line],
  ]);
}

/** Identity of a set of cases: order-independent, duplicates count. */
export function datasetFingerprint(contentHashes: readonly string[]): string {
  return sha256([...contentHashes].sort());
}

/** Identity of the captured skills, in prompt order. */
export function skillsHash(skills: readonly EvalRunSkill[]): string {
  return sha256(skills.map((s) => [s.id, s.name, s.version, s.body, s.trusted]));
}
