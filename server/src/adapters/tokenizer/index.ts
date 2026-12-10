/**
 * tokenizer adapter — token counter for the repo-map budget search (T3).
 *
 * The repo-map renderer (pipeline/repo-map.ts) binary-searches the largest set
 * of symbols that fits a token budget; that loop calls `count()` ≤ ~13 times.
 *
 * Default impl: js-tiktoken `cl100k_base` (pure-JS, no natives). The encoder is
 * lazy-initialised (loading the BPE ranks is the heavy part) and any failure
 * falls back to the `ceil(chars / 4)` heuristic — the renderer must never throw.
 *
 * Scope: in-process, ONLY under modules/repo-intel. Swappable in tests via a
 * mock counter (ContainerOverrides.tokenizer).
 */
import { getEncoding, type Tiktoken } from 'js-tiktoken';

export interface Tokenizer {
  count(text: string): number;
  /** The first `max` tokens of `text` (the text itself when it is shorter). */
  head(text: string, max: number): string;
}

/** Heuristic fallback used before/instead of a real encoder. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Heuristic `head`: ~4 characters per token. */
export function approxHead(text: string, max: number): string {
  return text.slice(0, Math.max(0, max) * 4);
}

export class TiktokenTokenizer implements Tokenizer {
  private enc?: Tiktoken;
  private broken = false;

  count(text: string): number {
    if (this.broken) return approxTokens(text);
    try {
      this.enc ??= getEncoding('cl100k_base');
      return this.enc.encode(text).length;
    } catch {
      // BPE load failed once — don't retry per call; stick to the heuristic.
      this.broken = true;
      return approxTokens(text);
    }
  }

  head(text: string, max: number): string {
    if (this.broken) return approxHead(text, max);
    try {
      this.enc ??= getEncoding('cl100k_base');
      const ids = this.enc.encode(text);
      if (ids.length <= max) return text;
      return this.enc.decode(ids.slice(0, Math.max(0, max)));
    } catch {
      this.broken = true;
      return approxHead(text, max);
    }
  }
}
