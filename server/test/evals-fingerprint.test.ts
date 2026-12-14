import { describe, it, expect } from 'vitest';
import type { EvalRunSkill } from '@devdigest/shared';
import {
  caseContentHash,
  datasetFingerprint,
  skillsHash,
} from '../src/modules/evals/fingerprint.js';
import type { CaseContent } from '../src/modules/evals/types.js';

/**
 * Identity of case content, of a case set and of captured skills
 * (spec: specs/agent-evals.md AC-046, AC-047, AC-102, EC-18). Pure functions.
 */

const content = (over: Partial<CaseContent> = {}): CaseContent => ({
  input_diff: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -0,0 +1 @@\n+x',
  input_meta: { title: 'Add x', body: 'Adds x' },
  expected_output: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1 },
  ...over,
});

const skill = (over: Partial<EvalRunSkill> = {}): EvalRunSkill => ({
  id: 's1',
  name: 'alpha',
  version: 1,
  body: 'Be strict',
  trusted: true,
  ...over,
});

describe('caseContentHash', () => {
  it('AC-046: equal content has the same hash, also for a separately built copy', () => {
    // A set that "returns to an earlier content" (EC-18) must be recognised by value, not by identity.
    expect(caseContentHash(content())).toBe(caseContentHash(content()));
    expect(caseContentHash(content())).toMatch(/^[0-9a-f]{64}$/);
  });

  it('AC-046: a missing title or body is the same content as an empty one', () => {
    // null and '' mean "no title" in the prompt, so editing one into the other is not a content change.
    expect(caseContentHash(content({ input_meta: { title: null, body: null } }))).toBe(
      caseContentHash(content({ input_meta: { title: '', body: '' } })),
    );
  });

  it.each([
    ['the diff', content({ input_diff: content().input_diff + '\n+y' })],
    ['the title', content({ input_meta: { title: 'Other', body: 'Adds x' } })],
    ['the body', content({ input_meta: { title: 'Add x', body: 'Adds y' } })],
    [
      'the expected file',
      content({ expected_output: { type: 'must_find', file: 'b.ts', start_line: 1, end_line: 1 } }),
    ],
    [
      'the expected start line',
      content({ expected_output: { type: 'must_find', file: 'a.ts', start_line: 2, end_line: 2 } }),
    ],
    [
      'the expected end line',
      content({ expected_output: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 3 } }),
    ],
    [
      'the expectation type',
      content({ expected_output: { type: 'must_not_flag', file: 'a.ts', start_line: 1, end_line: 1 } }),
    ],
    ['a whole-diff expectation', content({ expected_output: { type: 'must_not_flag', whole_diff: true } })],
  ])('AC-046: changing %s changes the hash', (_what, changed) => {
    // Every field a run depends on is part of the case's identity.
    expect(caseContentHash(changed)).not.toBe(caseContentHash(content()));
  });

  it('AC-046: title and body are not concatenated, so moving text between them changes the hash', () => {
    const a = content({ input_meta: { title: 'ab', body: 'c' } });
    const b = content({ input_meta: { title: 'a', body: 'bc' } });

    // Same characters in the same order, different fields: different content.
    expect(caseContentHash(a)).not.toBe(caseContentHash(b));
  });

  it('AC-046: a must_not_flag range and a whole-diff expectation are different content', () => {
    const range = content({
      expected_output: { type: 'must_not_flag', file: 'a.ts', start_line: 1, end_line: 1 },
    });
    const whole = content({ expected_output: { type: 'must_not_flag', whole_diff: true } });

    // Both are "must not flag", but one covers a place and the other the whole diff.
    expect(caseContentHash(range)).not.toBe(caseContentHash(whole));
  });
});

describe('datasetFingerprint', () => {
  it('AC-046 / EC-18: the same set of cases has the same fingerprint in any order', () => {
    // A set rebuilt in another order is the same dataset version.
    expect(datasetFingerprint(['h1', 'h2', 'h3'])).toBe(datasetFingerprint(['h3', 'h1', 'h2']));
  });

  it('AC-047: adding, removing or changing a case changes the fingerprint', () => {
    const base = datasetFingerprint(['h1', 'h2']);

    // A new case, a removed case and a replaced case each make a new dataset.
    expect(datasetFingerprint(['h1', 'h2', 'h3'])).not.toBe(base);
    expect(datasetFingerprint(['h1'])).not.toBe(base);
    expect(datasetFingerprint(['h1', 'h9'])).not.toBe(base);
  });

  it('AC-046: duplicates count (two cases with equal content differ from one)', () => {
    // Two identical cases are two executions per trial, so the set differs from a single case.
    expect(datasetFingerprint(['h1', 'h1'])).not.toBe(datasetFingerprint(['h1']));
  });

  it('AC-046: does not reorder the caller\'s array', () => {
    const hashes = ['b', 'a', 'c'];

    datasetFingerprint(hashes);

    // The input is read-only for the function.
    expect(hashes).toEqual(['b', 'a', 'c']);
  });

  it('AC-046: an empty set has a stable fingerprint of its own', () => {
    expect(datasetFingerprint([])).toBe(datasetFingerprint([]));
    expect(datasetFingerprint([])).not.toBe(datasetFingerprint(['h1']));
  });
});

describe('skillsHash', () => {
  it('AC-042 / EC-09: the same skills in the same order have the same hash', () => {
    expect(skillsHash([skill(), skill({ id: 's2', name: 'beta' })])).toBe(
      skillsHash([skill(), skill({ id: 's2', name: 'beta' })]),
    );
  });

  it('EC-09: skill text edited without a new version still changes the hash', () => {
    // The version number alone would miss an edit of the body; the hash must see it.
    expect(skillsHash([skill({ body: 'Be lenient' })])).not.toBe(skillsHash([skill()]));
  });

  it.each([
    ['the version', { version: 2 }],
    ['the name', { name: 'renamed' }],
    ['the id', { id: 's9' }],
    ['the trusted flag', { trusted: false }],
  ])('AC-108: changing %s changes the hash', (_what, over) => {
    expect(skillsHash([skill(over)])).not.toBe(skillsHash([skill()]));
  });

  it('AC-108: the order of the skills is part of the identity (prompt order)', () => {
    const a = skill({ id: 'a', name: 'a' });
    const b = skill({ id: 'b', name: 'b' });

    // Skills render in this order in the prompt, so a reorder is a change.
    expect(skillsHash([a, b])).not.toBe(skillsHash([b, a]));
  });

  it('AC-042: no skills and one skill differ', () => {
    expect(skillsHash([])).not.toBe(skillsHash([skill()]));
  });
});
