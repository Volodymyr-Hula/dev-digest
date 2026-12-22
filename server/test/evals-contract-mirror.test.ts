import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

/**
 * The eval contracts live in two copies: `server/src/vendor/shared` is the source of truth and
 * `client/src/vendor/shared` a mirror (spec: specs/agent-evals.md NFR-05, C-01..C-06, C-12).
 * The client copy has drifted before, so the file must stay byte-identical.
 */

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)));

describe('contracts/eval.ts mirror', () => {
  it('NFR-05: the server and the client copy are byte-identical', () => {
    const server = read('../src/vendor/shared/contracts/eval.ts');
    const client = read('../../client/src/vendor/shared/contracts/eval.ts');

    // Same size first, so a mismatch names the cheap fact before the byte offset.
    expect(client.length).toBe(server.length);
    // Any difference (also whitespace or line endings) means the copies drifted: mirror the server file into the client.
    expect(client.equals(server)).toBe(true);
  });

  it('NFR-05: the copies are real contract files, not two empty or missing ones', () => {
    const server = read('../src/vendor/shared/contracts/eval.ts').toString('utf8');

    // The file holds the zod schemas the spec names (C-01, C-03, C-05).
    expect(server).toContain('export const EvalExpectation');
    expect(server).toContain('export const EvalRunRecord');
    expect(server).toContain('export const EvalComparison');
  });
});
