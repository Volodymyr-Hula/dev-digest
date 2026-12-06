import { describe, it, expect } from 'vitest';
import { loadConfig, parseProjectDocGlobs } from '../src/platform/config.js';

describe('PROJECT_DOCS_GLOBS (C-07, AC-002)', () => {
  it('defaults to the specs/docs/insights glob when unset, empty or blank', () => {
    const expected = ['**/{specs,docs,insights}/**/*.md'];
    expect(loadConfig({}).projectDocGlobs).toEqual(expected);
    expect(loadConfig({ PROJECT_DOCS_GLOBS: '' }).projectDocGlobs).toEqual(expected);
    expect(loadConfig({ PROJECT_DOCS_GLOBS: ' ; ; ' }).projectDocGlobs).toEqual(expected);
  });

  it('splits on `;` (not on the commas of {a,b}) and trims', () => {
    expect(loadConfig({ PROJECT_DOCS_GLOBS: 'a/*.md;b/**/*.md' }).projectDocGlobs).toEqual([
      'a/*.md',
      'b/**/*.md',
    ]);
    expect(
      loadConfig({ PROJECT_DOCS_GLOBS: ' x/{a,b}/*.md ; y/*.md ' }).projectDocGlobs,
    ).toEqual(['x/{a,b}/*.md', 'y/*.md']);
  });

  it('fails boot on an absolute glob', () => {
    expect(() => loadConfig({ PROJECT_DOCS_GLOBS: '/etc/*.md' })).toThrow(/absolute/i);
    expect(() => parseProjectDocGlobs('docs/*.md;/etc/*.md')).toThrow();
    expect(() => parseProjectDocGlobs('C:/docs/*.md')).toThrow();
  });

  it('fails boot on a glob holding a `..` segment', () => {
    expect(() => loadConfig({ PROJECT_DOCS_GLOBS: 'a/../b.md' })).toThrow(/\.\./);
    expect(() => parseProjectDocGlobs('../x.md')).toThrow();
    expect(() => parseProjectDocGlobs('a\\..\\b.md')).toThrow();
  });

  it('accepts a name that merely contains two dots', () => {
    expect(parseProjectDocGlobs('docs/a..b/*.md')).toEqual(['docs/a..b/*.md']);
  });
});
