import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, Zip, ZipDeflate, zipSync } from 'fflate';
import type { CiResultArtifact } from '@devdigest/shared';
import { parseResultZip, verify, type RunFacts } from '../src/modules/ci/verify.js';

/**
 * A downloaded result is untrusted (specs/export-to-ci.md AC-063, AC-064, NFR-03; contract C-04).
 */

const RESULT_NAME = 'devdigest-result.json';
const LIMIT = 64 * 1024;
const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

const ARTIFACT: CiResultArtifact = {
  agent: 'Security Reviewer',
  agent_slug: 'security-reviewer',
  repo: 'acme/web',
  pr_number: 42,
  head_sha: SHA,
  workflow_run_id: 9_000_000_001,
  run_attempt: 2,
  verdict: 'request_changes',
  findings_count: 6,
  critical: 1,
  warning: 2,
  suggestion: 3,
  blockers: 1,
  model: 'anthropic/claude-sonnet-4',
  tokens_in: 1200,
  tokens_out: 340,
  cost_usd: 0.012,
  duration_ms: 45_000,
  version: '2',
};

const FACTS: RunFacts = {
  repo: 'acme/web',
  pullNumbers: [42],
  headSha: SHA,
  runId: 9_000_000_001,
  attempt: 2,
  slug: 'security-reviewer',
};

const zipOf = (text: string | Uint8Array, name = RESULT_NAME) =>
  zipSync({ [name]: typeof text === 'string' ? strToU8(text) : text });

/** A zip written as a stream, as GitHub's artifacts are: sizes follow the data, not in the local header. */
function streamedZip(entries: [name: string, data: Uint8Array][]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const zip = new Zip((err, chunk) => {
    if (err) throw err;
    chunks.push(chunk);
  });
  for (const [name, data] of entries) {
    const file = new ZipDeflate(name);
    zip.add(file);
    file.push(data, true);
  }
  zip.end();
  return new Uint8Array(Buffer.concat(chunks));
}

/** The artifact's JSON padded with trailing spaces to exactly `bytes` bytes (still valid JSON). */
function paddedJson(bytes: number): Uint8Array {
  const json = strToU8(JSON.stringify(ARTIFACT));
  const out = new Uint8Array(bytes).fill(0x20);
  out.set(json);
  return out;
}

beforeEach(() => {
  // Zip headers carry the current time; fix it.
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('parseResultZip: reading the artifact', () => {
  it('AC-064: returns the result of a well-formed artifact', () => {
    // A result that matches C-04 is read as written.
    expect(parseResultZip(zipOf(JSON.stringify(ARTIFACT)))).toEqual(ARTIFACT);
  });

  it('AC-064: reads a streamed zip with other entries and several KB of compressed data', () => {
    // Letters that compress badly, so the archive is fed in more than one step.
    let seed = 7;
    const noise = new Uint8Array(40_000).map(() => 65 + ((seed = (seed * 48271) % 2147483647) % 26));
    const json = strToU8(JSON.stringify({ ...ARTIFACT, padding: new TextDecoder().decode(noise) }));
    const bytes = streamedZip([
      ['notes.txt', noise],
      [RESULT_NAME, json],
    ]);

    // The fixture really spans several 4 KB pieces and defers the sizes (flag bit 3).
    expect(bytes.byteLength).toBeGreaterThan(16_000);
    expect(bytes[6]! & 8).toBe(8);
    // The result is found and read in full.
    expect(parseResultZip(bytes)).toEqual(ARTIFACT);
  });

  it('AC-064: accepts null cost and tokens and a missing runner version', () => {
    const { version: _version, ...rest } = ARTIFACT;
    const bare = { ...rest, tokens_in: null, tokens_out: null, cost_usd: null };

    // A run with unknown cost and tokens, from a runner that sends no version, is valid.
    expect(parseResultZip(zipOf(JSON.stringify(bare)))).toEqual(bare);
  });

  it('AC-064: drops unknown keys instead of passing them on to the stored run', () => {
    const extra = { ...ARTIFACT, status: 'succeeded', source: 'local', workspace_id: 'other', findings: [{ x: 1 }] };

    // Only the contract's fields come out of an untrusted file.
    expect(parseResultZip(zipOf(JSON.stringify(extra)))).toEqual(ARTIFACT);
  });

  it.each([
    ['another file name', 'result.json'],
    ['the name inside a folder', `out/${RESULT_NAME}`],
    ['a path that climbs out', `../${RESULT_NAME}`],
    ['another letter case', 'DevDigest-Result.json'],
  ])('AC-064: rejects a zip that has %s', (_l, name) => {
    // Only the file the workflow uploads counts as a result.
    expect(parseResultZip(zipOf(JSON.stringify(ARTIFACT), name))).toBeNull();
  });

  it.each([
    ['nothing', new Uint8Array(0)],
    ['the bare JSON, not zipped', strToU8(JSON.stringify(ARTIFACT))],
    ['an HTML error page', strToU8('<html>Not found</html>')],
    ['a zip cut in half', zipOf(JSON.stringify(ARTIFACT)).slice(0, 80)],
    ['an empty zip', zipSync({})],
  ])('AC-064: rejects %s without throwing', (_l, bytes) => {
    // A broken download is an invalid result, not a crash of the sync.
    expect(parseResultZip(bytes)).toBeNull();
  });

  it.each([
    ['not JSON', strToU8('{"agent": ')],
    ['empty', new Uint8Array(0)],
    ['not UTF-8', new Uint8Array([0x22, 0xff, 0xfe, 0x22])],
    ['a JSON array', strToU8(JSON.stringify([ARTIFACT]))],
    ['JSON null', strToU8('null')],
  ])('AC-064: rejects a result file that is %s', (_l, data) => {
    // Anything but one JSON object of the contract is invalid.
    expect(parseResultZip(zipOf(data))).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['no agent name', { agent: undefined }],
    ['an empty agent name', { agent: '' }],
    ['a path as slug', { agent_slug: '../security' }],
    ['a slug of 65 characters', { agent_slug: 'a'.repeat(65) }],
    ['an over-long repository', { repo: 'r'.repeat(201) }],
    ['PR number 0', { pr_number: 0 }],
    ['a PR number as text', { pr_number: '42' }],
    ['a fractional PR number', { pr_number: 4.5 }],
    ['a short SHA', { head_sha: 'a1b2c3d' }],
    ['an upper-case SHA', { head_sha: SHA.toUpperCase() }],
    ['run id 0', { workflow_run_id: 0 }],
    ['attempt 0', { run_attempt: 0 }],
    ['an unknown verdict', { verdict: 'APPROVE' }],
    ['no critical count', { critical: undefined }],
    ['a negative count', { warning: -1 }],
    ['a count over the bound', { suggestion: 100_001 }],
    ['no blockers', { blockers: undefined }],
    ['an empty model', { model: '' }],
    ['no tokens_in', { tokens_in: undefined }],
    ['tokens beyond int4', { tokens_out: 2_147_483_648 }],
    ['a negative cost', { cost_usd: -0.01 }],
    ['a negative duration', { duration_ms: -1 }],
    ['a duration beyond int4', { duration_ms: 2_147_483_648 }],
    ['an over-long version', { version: 'v'.repeat(41) }],
  ])('AC-064: rejects a result with %s', (_l, change) => {
    // One field off contract makes the whole result invalid.
    expect(parseResultZip(zipOf(JSON.stringify({ ...ARTIFACT, ...change })))).toBeNull();
  });
});

describe('parseResultZip: size limit', () => {
  it('NFR-03: reads a result of exactly 64 KB and rejects one byte more', () => {
    // At the limit the file is still read.
    expect(parseResultZip(zipOf(paddedJson(LIMIT)))).toEqual(ARTIFACT);
    // One byte over is refused, although the JSON itself is valid.
    expect(parseResultZip(zipOf(paddedJson(LIMIT + 1)))).toBeNull();
    // The same holds for a streamed zip, which declares no size up front.
    expect(parseResultZip(streamedZip([[RESULT_NAME, paddedJson(LIMIT + 1)]]))).toBeNull();
  });

  it('NFR-03: stops a zip bomb whose headers claim it is small', () => {
    const bytes = zipOf(paddedJson(16 * 1024 * 1024));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let patched = 0;
    for (let i = 0; i + 4 <= bytes.byteLength; i++) {
      // Uncompressed size: offset 22 of a local header, offset 24 of a central directory entry.
      const offset = { 0x04034b50: 22, 0x02014b50: 24 }[view.getUint32(i, true)];
      if (offset === undefined) continue;
      view.setUint32(i + offset, 100, true);
      patched++;
    }

    // Both headers now lie (100 bytes) and the download itself is well under the 1 MB artifact cap.
    expect(patched).toBe(2);
    expect(view.getUint32(22, true)).toBe(100);
    expect(bytes.byteLength).toBeLessThan(1_048_576);
    // The limit is on what actually comes out, so the valid-looking JSON is never accepted.
    expect(parseResultZip(bytes)).toBeNull();
  });
});

describe('verify: the result against what GitHub says about the run', () => {
  it('AC-063: accepts a result whose identity and counts match', () => {
    // null means "no reason to reject".
    expect(verify(ARTIFACT, FACTS)).toBeNull();
  });

  it('AC-063: compares the repository name without regard to case', () => {
    // GitHub repository names are case-insensitive.
    expect(verify({ ...ARTIFACT, repo: 'Acme/Web' }, FACTS)).toBeNull();
  });

  it('AC-063: accepts any of the pull requests GitHub lists for the run', () => {
    // One head branch can back several PRs.
    expect(verify(ARTIFACT, { ...FACTS, pullNumbers: [7, 42] })).toBeNull();
  });

  it.each<[string, Partial<CiResultArtifact>]>([
    ['repository', { repo: 'acme/other' }],
    ['PR number', { pr_number: 43 }],
    ['commit SHA', { head_sha: 'f'.repeat(40) }],
    ['workflow run id', { workflow_run_id: 9_000_000_002 }],
    ['run attempt', { run_attempt: 1 }],
    ['agent slug', { agent_slug: 'security-reviewer-2' }],
  ])('AC-063: rejects a result with another %s as unverified', (_l, change) => {
    // A single differing identity field means the file does not belong to this run.
    expect(verify({ ...ARTIFACT, ...change }, FACTS)).toBe('unverified result');
  });

  it.each<[string, Partial<RunFacts>]>([
    ['pull request', { pullNumbers: [] }],
    ['head commit', { headSha: null }],
  ])('AC-063: rejects when GitHub knows no %s for the run', (_l, change) => {
    // What cannot be confirmed is not trusted.
    expect(verify(ARTIFACT, { ...FACTS, ...change })).toBe('unverified result');
  });

  it.each<[string, Partial<CiResultArtifact>]>([
    ['more findings than severities', { findings_count: 7 }],
    ['fewer findings than severities', { findings_count: 5 }],
    ['a clean total hiding a critical', { findings_count: 0 }],
  ])('AC-064: rejects %s as an invalid result', (_l, change) => {
    // The severity counts must add up to the total.
    expect(verify({ ...ARTIFACT, ...change }, FACTS)).toBe('invalid result');
  });
});
