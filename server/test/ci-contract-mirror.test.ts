import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

/**
 * The Export-to-CI contracts live in two copies: `server/src/vendor/shared` is the source of truth
 * and `client/src/vendor/shared` a mirror (spec: specs/export-to-ci.md, Module contracts). Only the
 * CI block of `eval-ci.ts` is compared: `ConformanceInput.provider`, outside it, is known to differ.
 */

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const START = '// Export-to-CI + CI Runs';
const END = '// Conformance (PRD';

function ciBlock(source: string): string {
  const from = source.indexOf(START);
  const to = source.indexOf(END);
  // Both section headers must be there, or the slice would compare the wrong text.
  expect(from).toBeGreaterThanOrEqual(0);
  expect(to).toBeGreaterThan(from);
  return source.slice(from, to);
}

describe('contracts/eval-ci.ts mirror, CI block', () => {
  it('the server and the client copy of the CI contracts are the same', () => {
    const server = ciBlock(read('../src/vendor/shared/contracts/eval-ci.ts'));
    const client = ciBlock(read('../../client/src/vendor/shared/contracts/eval-ci.ts'));

    // Any difference means the copies drifted: mirror the server block into the client.
    expect(client).toBe(server);
  });

  it('the compared block holds the CI contracts, not an empty section', () => {
    const block = ciBlock(read('../src/vendor/shared/contracts/eval-ci.ts'));

    // The contracts the spec names (C-01..C-07).
    for (const name of [
      'AgentManifest',
      'CiPreviewInput',
      'CiExportInput',
      'CiInstallation',
      'CiRun',
      'CiResultArtifact',
      'CiSyncResult',
    ]) {
      expect(block).toContain(`export const ${name} `);
    }
  });
});
