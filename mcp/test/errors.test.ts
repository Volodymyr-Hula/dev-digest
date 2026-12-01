import { describe, expect, it } from 'vitest';
import { DevDigestApiError } from '../src/api.js';
import { mapError, ToolFailure, toolError, toolOk } from '../src/errors.js';

const URL_ = 'http://127.0.0.1:13001';

describe('toolOk / toolError (FR-032)', () => {
  it('toolOk carries structuredContent and one text block with the same JSON', () => {
    const obj = { a: 1, b: [{ c: 'x' }] };
    const r = toolOk(obj);
    expect(r.structuredContent).toEqual(obj);
    expect(r.content).toHaveLength(1);
    expect(JSON.parse(r.content[0]!.text)).toEqual(obj);
  });

  it('toolError is isError with the text and no structuredContent', () => {
    const r = toolError('boom');
    expect(r).toEqual({ isError: true, content: [{ type: 'text', text: 'boom' }] });
  });
});

describe('mapError', () => {
  it('unreachable names the API URL and ./scripts/dev.sh (FR-027)', () => {
    const t = mapError(new DevDigestApiError('unreachable', 'GET /agents', 'fetch failed'), URL_);
    expect(t).toContain(URL_);
    expect(t).toContain('./scripts/dev.sh');
  });

  it('429 says rate limit and to wait about a minute, whatever the body code (FR-030)', () => {
    const t = mapError(new DevDigestApiError('http', 'POST /pulls/p/review', 'x', 429, 'internal_error'), URL_);
    expect(t).toMatch(/rate limit/i);
    expect(t).toMatch(/minute/);
  });

  it('other http errors carry route, status and envelope message (FR-031)', () => {
    const t = mapError(new DevDigestApiError('http', 'GET /repos', 'db down', 500), URL_);
    expect(t).toContain('GET /repos');
    expect(t).toContain('500');
    expect(t).toContain('db down');
  });

  it('bad_response carries route and status (FR-031)', () => {
    const t = mapError(new DevDigestApiError('bad_response', 'GET /agents', '(root): Expected array', 200), URL_);
    expect(t).toContain('GET /agents');
    expect(t).toContain('200');
  });

  it('ToolFailure text passes through; unknown errors fall back to their message', () => {
    expect(mapError(new ToolFailure('custom hint'), URL_)).toBe('custom hint');
    expect(mapError(new Error('plain'), URL_)).toBe('plain');
    expect(mapError('str', URL_)).toBe('str');
  });
});
