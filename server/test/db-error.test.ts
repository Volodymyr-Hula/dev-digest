import { DrizzleQueryError } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { safeDbError } from '../src/platform/db-error.js';
import { dbText } from '../src/modules/evals/db-text.js';
import { normalizeCaseDiff } from '../src/modules/evals/diff.js';

describe('safeDbError (NFR-11)', () => {
  it('keeps the driver reason and drops the bound parameters', () => {
    const cause = Object.assign(new Error('duplicate key'), { code: '23505', detail: 'SECRET-DIFF' });
    const safe = safeDbError(new DrizzleQueryError('insert into t values ($1)', ['SECRET-DIFF'], cause));
    // The reason stays useful for debugging.
    expect(safe).toMatchObject({ message: 'duplicate key', code: '23505' });
    // A diff passed as a parameter never reaches the log or the stored run error.
    expect(JSON.stringify(safe)).not.toContain('SECRET-DIFF');
  });

  it('returns null for an error that is not a query error', () => {
    // Other errors keep their own message.
    expect(safeDbError(new Error('boom'))).toBeNull();
  });
});

describe('error handler for a failed query (NFR-11)', () => {
  it('answers a generic 500 and logs no bound parameter', async () => {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    const app = await buildApp({ config });
    const logged = vi.spyOn(app.log, 'error');
    app.get('/boom', async () => {
      throw new DrizzleQueryError('insert ($1)', ['SECRET-DIFF'], new Error('connection lost'));
    });
    const res = await app.inject({ method: 'GET', url: '/boom' });
    await app.close();
    // The client learns nothing about the query.
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: { code: 'internal_error', message: 'Internal error' } });
    // The log keeps the reason and not the parameters.
    expect(JSON.stringify(logged.mock.calls)).toContain('connection lost');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('SECRET-DIFF');
  });
});

describe('dbText', () => {
  it('drops NUL and replaces half a surrogate pair, and keeps a whole emoji', () => {
    // Postgres rejects NUL and lone surrogates in jsonb; a valid pair is ordinary text.
    expect(dbText('a\u0000b \uD83D c \uDE00 \u{1F600}')).toBe('ab � c � \u{1F600}');
  });
});

describe('normalizeCaseDiff cost', () => {
  it('handles a header with 200K tabs and a lone CR in linear time', () => {
    const tail = '\t'.repeat(200_000) + '\rx';
    const started = performance.now();
    const out = normalizeCaseDiff(`--- a/x.ts${tail}\n+++ b/x.ts${tail}\n@@ -1 +1 @@\n-a\n+b\n`);
    // Everything from the first tab on is dropped.
    expect(out).toContain('+++ b/x.ts\n');
    // The quadratic version needs many seconds; the bound is generous to stay stable on slow CI.
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
