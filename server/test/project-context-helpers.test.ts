import { describe, it, expect } from 'vitest';
import { PROJECT_CONTEXT_LIMITS } from '@devdigest/shared';
import {
  applyBudgets,
  compileGlobs,
  docTypeFor,
  groupUsage,
  matchesAny,
  mergeRequested,
  truncationMarker,
  validateDocPath,
} from '../src/modules/project-context/helpers.js';
import type { InheritedRow, TokenCounter } from '../src/modules/project-context/types.js';

/** Deterministic fake: one whitespace-separated word = one token. */
const words: TokenCounter = {
  count: (t) => t.split(/\s+/).filter(Boolean).length,
  head: (t, max) => t.split(/\s+/).filter(Boolean).slice(0, max).join(' '),
};
const doc = (n: number) => Array.from({ length: n }, () => 'w').join(' ');

const DEFAULT_GLOB = '**/{specs,docs,insights}/**/*.md';

describe('glob subset (AC-001)', () => {
  const m = compileGlobs([DEFAULT_GLOB]);

  it('matches the default glob at any depth and not a file named docs.md', () => {
    expect(matchesAny('docs/a.md', m)).toBe(true);
    expect(matchesAny('server/specs/b/c.md', m)).toBe(true);
    expect(matchesAny('a/b/insights/deep/er/x.md', m)).toBe(true);
    expect(matchesAny('docs.md', m)).toBe(false);
    expect(matchesAny('docs/a.txt', m)).toBe(false);
    expect(matchesAny('other/a.md', m)).toBe(false);
    expect(matchesAny('Docs/a.md', m)).toBe(false); // case-sensitive
  });

  it('supports `*` inside one segment, `?`, and treats dots as literals', () => {
    const g = compileGlobs(['a/*.md', 'b/?.md']);
    expect(matchesAny('a/x.md', g)).toBe(true);
    expect(matchesAny('a/x/y.md', g)).toBe(false); // `*` never crosses `/`
    expect(matchesAny('axmd', compileGlobs(['a.md']))).toBe(false);
    expect(matchesAny('b/c.md', g)).toBe(true);
    expect(matchesAny('b/cc.md', g)).toBe(false);
  });
});

describe('docTypeFor (AC-004, AC-005, EC-10)', () => {
  it('uses the nearest specs/docs/insights directory, else other', () => {
    expect(docTypeFor('docs/specs/a.md')).toBe('specs');
    expect(docTypeFor('specs/docs/a.md')).toBe('docs');
    expect(docTypeFor('x/insights/a.md')).toBe('insights');
    expect(docTypeFor('notes/a.md')).toBe('other');
    expect(docTypeFor('a.md')).toBe('other');
  });

  it('does not take the type from the file name', () => {
    expect(docTypeFor('notes/docs.md')).toBe('other');
  });
});

describe('validateDocPath (AC-010)', () => {
  const m = compileGlobs([DEFAULT_GLOB]);
  const reason = (p: string) => {
    const r = validateDocPath(p, m);
    return r.ok ? null : r.reason;
  };

  it('accepts a normal matching doc path', () => {
    expect(validateDocPath('docs/a.md', m)).toEqual({ ok: true });
    expect(validateDocPath('server/specs/b/c.md', m)).toEqual({ ok: true });
  });

  it.each([
    ['../a.md'],
    ['docs/../../a.md'],
    ['/a.md'],
    ['/etc/docs/a.md'],
    ['C:/docs/a.md'],
    ['docs/a\0.md'],
    ['docs/a.txt'],
    ['docs\\a.md'],
    ['.git/docs/a.md'],
    ['docs/node_modules/x/a.md'],
    ['notes/a.md'], // valid .md but outside the configured globs
    [''],
    ['docs//a.md'],
    ['docs/./a.md'],
  ])('rejects %j', (p) => {
    expect(reason(p)).not.toBeNull();
  });

  it('reports a specific reason per rule', () => {
    expect(reason('../a.md')).toBe('parent_segment');
    expect(reason('/a.md')).toBe('absolute');
    expect(reason('docs/a\0.md')).toBe('nul_byte');
    expect(reason('docs/a.txt')).toBe('not_markdown');
    expect(reason('docs\\a.md')).toBe('backslash');
    expect(reason('docs/node_modules/a.md')).toBe('excluded_dir');
    expect(reason('notes/a.md')).toBe('no_glob_match');
  });
});

describe('mergeRequested (AC-060, EC-02)', () => {
  const row = (skillId: string, skillName: string, path: string, position: number): InheritedRow => ({
    skillId,
    skillName,
    path,
    position,
  });

  it('puts agent paths first, then inherited rows in the order given (already prompt order)', () => {
    const merged = mergeRequested(
      ['docs/agent-1.md', 'docs/agent-2.md'],
      [
        row('s-a', 'alpha', 'docs/a-1.md', 0),
        row('s-a', 'alpha', 'docs/a-2.md', 1),
        row('s-z', 'zeta', 'docs/z-1.md', 0),
      ],
    );
    expect(merged.map((d) => d.path)).toEqual([
      'docs/agent-1.md',
      'docs/agent-2.md',
      'docs/a-1.md',
      'docs/a-2.md',
      'docs/z-1.md',
    ]);
    expect(merged[0]!.sources).toEqual([{ kind: 'agent' }]);
    expect(merged[2]!.sources).toEqual([{ kind: 'skill', id: 's-a', name: 'alpha' }]);
  });

  it('dedups a shared path at its first position and lists every owner as a source', () => {
    const merged = mergeRequested(
      ['docs/shared.md', 'docs/own.md'],
      [
        row('s-a', 'alpha', 'docs/only-a.md', 0),
        row('s-a', 'alpha', 'docs/shared.md', 1),
        row('s-b', 'beta', 'docs/shared.md', 0),
      ],
    );
    expect(merged.map((d) => d.path)).toEqual([
      'docs/shared.md',
      'docs/own.md',
      'docs/only-a.md',
    ]);
    expect(merged[0]!.sources).toEqual([
      { kind: 'agent' },
      { kind: 'skill', id: 's-a', name: 'alpha' },
      { kind: 'skill', id: 's-b', name: 'beta' },
    ]);
  });

  it('keeps the position of a path first seen in a skill when two skills share it', () => {
    const merged = mergeRequested(
      [],
      [row('s-a', 'alpha', 'docs/y.md', 0), row('s-a', 'alpha', 'docs/x.md', 1), row('s-b', 'beta', 'docs/x.md', 0)],
    );
    expect(merged.map((d) => d.path)).toEqual(['docs/y.md', 'docs/x.md']);
    expect(merged[1]!.sources.map((s) => (s.kind === 'skill' ? s.name : 'agent'))).toEqual([
      'alpha',
      'beta',
    ]);
  });

  it('does not re-sort inherited rows (SQL order is the single source of truth)', () => {
    // Byte order puts 'Zeta' before 'alpha'; localeCompare would flip them.
    const merged = mergeRequested([], [row('s-z', 'Zeta', 'docs/z.md', 0), row('s-a', 'alpha', 'docs/a.md', 0)]);
    expect(merged.map((d) => d.path)).toEqual(['docs/z.md', 'docs/a.md']);
  });

  it('returns [] when nothing is attached', () => {
    expect(mergeRequested([], [])).toEqual([]);
  });
});

describe('applyBudgets (AC-068, AC-069)', () => {
  it('uses the contract limits by default (8000 per doc, 20000 total)', () => {
    expect(PROJECT_CONTEXT_LIMITS.perDocTokens).toBe(8000);
    expect(PROJECT_CONTEXT_LIMITS.totalTokens).toBe(20000);
  });

  it('keeps a doc within the per-doc limit untouched', () => {
    const { results, totalTokens } = applyBudgets([{ path: 'a.md', content: doc(8000) }], words);
    expect(results).toEqual([
      { path: 'a.md', status: 'included', tokens: 8000, content: doc(8000) },
    ]);
    expect(totalTokens).toBe(8000);
  });

  it('cuts a 9000-token doc to its first 8000 tokens plus the marker and marks it truncated', () => {
    const { results, totalTokens } = applyBudgets([{ path: 'big.md', content: doc(9000) }], words);
    const r = results[0]!;
    expect(r.status).toBe('truncated');
    expect(truncationMarker(8000, 9000)).toBe('[truncated: 8000 of 9000 tokens]');
    expect(r.content).toBe(`${doc(8000)}\n[truncated: 8000 of 9000 tokens]`);
    // the budget counts the injected text, not the original
    expect(r.tokens).toBe(words.count(r.content!));
    expect(r.tokens).toBeLessThan(9000);
    expect(totalTokens).toBe(r.tokens);
  });

  it('skips the doc that would exceed the total and still includes a later small one', () => {
    const { results, totalTokens } = applyBudgets(
      [
        { path: 'one.md', content: doc(8000) },
        { path: 'two.md', content: doc(8000) },
        { path: 'three.md', content: doc(8000) },
        { path: 'small.md', content: doc(1000) },
      ],
      words,
    );
    expect(results.map((r) => [r.path, r.status])).toEqual([
      ['one.md', 'included'],
      ['two.md', 'included'],
      ['three.md', 'skipped_budget'],
      ['small.md', 'included'],
    ]);
    const skipped = results[2]!;
    expect(skipped.tokens).toBe(0);
    expect(skipped.content).toBeUndefined();
    expect(totalTokens).toBe(17000);
  });

  it('never lets the total exceed the limit', () => {
    const docs = Array.from({ length: 6 }, (_, i) => ({ path: `d${i}.md`, content: doc(7000) }));
    const { totalTokens, results } = applyBudgets(docs, words);
    expect(totalTokens).toBeLessThanOrEqual(20000);
    expect(results.filter((r) => r.status === 'included')).toHaveLength(2);
    expect(results.filter((r) => r.status === 'skipped_budget')).toHaveLength(4);
  });

  it('handles an empty list', () => {
    expect(applyBudgets([], words)).toEqual({ results: [], totalTokens: 0 });
  });
});

describe('groupUsage (C-08)', () => {
  it('groups by path, lists an agent once and sorts paths and names', () => {
    const rows = [
      { path: 'specs/b.md', kind: 'agent' as const, id: 'a2', name: 'Zed' },
      { path: 'specs/b.md', kind: 'agent' as const, id: 'a1', name: 'Amy' },
      // attached directly and inherited from a skill: still one agent
      { path: 'specs/b.md', kind: 'agent' as const, id: 'a1', name: 'Amy' },
      { path: 'docs/a.md', kind: 'skill' as const, id: 's1', name: 'zod' },
    ];
    // Expected: paths ascending, names ascending, no duplicate agent, a skill-only path has no agents.
    expect(groupUsage(rows)).toEqual([
      { path: 'docs/a.md', agents: [], skills: [{ id: 's1', name: 'zod' }] },
      { path: 'specs/b.md', agents: [{ id: 'a1', name: 'Amy' }, { id: 'a2', name: 'Zed' }], skills: [] },
    ]);
  });
});
