import { describe, it, expect } from 'vitest';
import { TiktokenTokenizer, approxHead, approxTokens } from '../src/adapters/tokenizer/index.js';

describe('Tokenizer.head (AC-068, NFR-04)', () => {
  const t = new TiktokenTokenizer();
  const long = Array.from({ length: 2000 }, (_, i) => `word${i} and some more text.`).join(' ');

  it('returns a prefix of at most max tokens for a long text', () => {
    expect(t.count(long)).toBeGreaterThan(100);
    const head = t.head(long, 100);
    expect(t.count(head)).toBeLessThanOrEqual(100);
    expect(head.length).toBeGreaterThan(0);
    expect(head.length).toBeLessThan(long.length);
    expect(long.startsWith(head)).toBe(true);
  });

  it('returns a short text unchanged', () => {
    expect(t.head('short text', 100)).toBe('short text');
    expect(t.head('', 100)).toBe('');
  });

  it('returns an empty string for max 0', () => {
    expect(t.head(long, 0)).toBe('');
  });
});

describe('heuristic fallback', () => {
  it('approxHead stays within the budget approxTokens measures', () => {
    const text = 'x'.repeat(10_000);
    expect(approxTokens(approxHead(text, 100))).toBeLessThanOrEqual(100);
    expect(approxHead('short', 100)).toBe('short');
  });
});
