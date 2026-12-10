import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isCloned, listDocs, readDoc } from '../src/modules/project-context/discovery.js';
import { compileGlobs } from '../src/modules/project-context/helpers.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const matchers = compileGlobs(['**/{specs,docs,insights}/**/*.md']);
const MB = 1024 * 1024;

let base: string;
let root: string;

async function put(rel: string, content: string | Buffer = '# doc\n'): Promise<void> {
  const full = join(root, rel);
  await mkdir(join(full, '..'), { recursive: true });
  await writeFile(full, content);
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'pcd-'));
  root = join(base, 'clone');
  await mkdir(root);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('listDocs (AC-001, AC-003, AC-006, AC-007)', () => {
  it('lists only matching .md files, sorted by path, with size and mtime', async () => {
    await put('specs/z.md', 'zz');
    await put('docs/b.md');
    await put('docs/a.md');
    await put('docs/nested/deep/c.md');
    await put('docs/notes.txt'); // not markdown
    await put('notes/x.md'); // markdown, outside the globs
    await put('docs.md'); // name only, no docs/ directory
    const { docs, truncated } = await listDocs(root, matchers);
    expect(docs.map((d) => d.path)).toEqual([
      'docs/a.md',
      'docs/b.md',
      'docs/nested/deep/c.md',
      'specs/z.md',
    ]);
    expect(truncated).toBe(false);
    const z = docs.find((d) => d.path === 'specs/z.md')!;
    expect(z.size).toBe(2);
    expect(z.mtimeMs).toBeGreaterThan(0);
  });

  it('skips symlinks, files over 2 MB, .git/ and node_modules/', async () => {
    await put('docs/keep.md');
    await put('docs/big.md', Buffer.alloc(2 * MB + 1, 'a'));
    await put('.git/docs/in-git.md');
    await put('node_modules/pkg/docs/in-nm.md');
    await put('docs/node_modules/in-nested-nm.md');
    await symlink(join(root, 'docs/keep.md'), join(root, 'docs/link.md'));
    await mkdir(join(base, 'outside/docs'), { recursive: true });
    await writeFile(join(base, 'outside/docs/leak.md'), 'secret');
    await symlink(join(base, 'outside'), join(root, 'docs/linked-dir'));
    const { docs } = await listDocs(root, matchers);
    expect(docs.map((d) => d.path)).toEqual(['docs/keep.md']);
  });

  it('keeps a file of exactly 2 MB', async () => {
    await put('docs/exact.md', Buffer.alloc(2 * MB, 'a'));
    const { docs } = await listDocs(root, matchers);
    expect(docs.map((d) => d.path)).toEqual(['docs/exact.md']);
  });

  it('caps the listing at 1000 docs and flags truncated; 1000 exactly is not truncated', async () => {
    await mkdir(join(root, 'docs'));
    await Promise.all(
      Array.from({ length: 1001 }, (_, i) =>
        writeFile(join(root, 'docs', `f${String(i).padStart(4, '0')}.md`), 'x'),
      ),
    );
    const over = await listDocs(root, matchers);
    expect(over.docs).toHaveLength(1000);
    expect(over.truncated).toBe(true);
    // the first 1000 by path are kept
    expect(over.docs[0]!.path).toBe('docs/f0000.md');
    expect(over.docs[999]!.path).toBe('docs/f0999.md');

    const exact = await listDocs(root, matchers, 1001);
    expect(exact.docs).toHaveLength(1001);
    expect(exact.truncated).toBe(false);
  });

  it('returns an empty, non-truncated list for a root that does not exist', async () => {
    expect(await listDocs(join(base, 'nope'), matchers)).toEqual({ docs: [], truncated: false });
  });
});

describe('readDoc (AC-061, AC-070, AC-071, EC-15, NFR-03)', () => {
  it('returns the UTF-8 text of a regular file', async () => {
    await put('docs/a.md', '# Привіт — ✓\nline 2\n');
    expect(await readDoc(root, 'docs/a.md')).toEqual({ ok: true, content: '# Привіт — ✓\nline 2\n' });
  });

  it('reports an absent file as missing', async () => {
    const r = await readDoc(root, 'docs/gone.md');
    expect(r).toMatchObject({ ok: false, status: 'missing' });
  });

  it('reports a missing parent directory as missing, not unreadable', async () => {
    expect(await readDoc(root, 'nope/deeper/a.md')).toMatchObject({ ok: false, status: 'missing' });
  });

  it('refuses a symlink as unreadable with reason symlink', async () => {
    await put('docs/real.md');
    await symlink(join(root, 'docs/real.md'), join(root, 'docs/link.md'));
    expect(await readDoc(root, 'docs/link.md')).toEqual({
      ok: false,
      status: 'unreadable',
      reason: 'symlink',
    });
  });

  it('refuses a file reached through a symlinked directory that leaves the clone', async () => {
    await mkdir(join(base, 'outside'));
    await writeFile(join(base, 'outside/leak.md'), 'secret');
    await symlink(join(base, 'outside'), join(root, 'docs-link'));
    const r = await readDoc(root, 'docs-link/leak.md');
    expect(r).toMatchObject({ ok: false, status: 'unreadable', reason: 'outside_clone' });
  });

  it('refuses a ../ traversal that reaches an existing file outside the clone', async () => {
    await writeFile(join(base, 'secret.md'), 'secret');
    const r = await readDoc(root, '../secret.md');
    expect(r.ok).toBe(false);
    expect(r).not.toHaveProperty('content');
  });

  it('refuses a file over 2 MB as unreadable too_large', async () => {
    await put('docs/big.md', Buffer.alloc(2 * MB + 1, 'a'));
    expect(await readDoc(root, 'docs/big.md')).toMatchObject({
      ok: false,
      status: 'unreadable',
      reason: 'too_large',
    });
  });

  it('refuses Latin-1 bytes as unreadable not_utf8', async () => {
    await put('docs/latin1.md', Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])); // "caf\xe9\n"
    expect(await readDoc(root, 'docs/latin1.md')).toEqual({
      ok: false,
      status: 'unreadable',
      reason: 'not_utf8',
    });
  });

  it('refuses a directory named like a doc as unreadable not_a_file', async () => {
    await mkdir(join(root, 'docs/dir.md'), { recursive: true });
    expect(await readDoc(root, 'docs/dir.md')).toMatchObject({
      ok: false,
      status: 'unreadable',
      reason: 'not_a_file',
    });
  });

  it('refuses absolute and NUL-containing paths as invalid_path', async () => {
    expect(await readDoc(root, '/etc/passwd')).toMatchObject({ ok: false, reason: 'invalid_path' });
    expect(await readDoc(root, 'docs/a\0.md')).toMatchObject({ ok: false, reason: 'invalid_path' });
  });

  it('reports a clone root that does not exist as unreadable not_cloned', async () => {
    expect(await readDoc(join(base, 'nope'), 'docs/a.md')).toEqual({
      ok: false,
      status: 'unreadable',
      reason: 'not_cloned',
    });
  });
});

describe('isCloned (AC-008, EC-09)', () => {
  it('is false without a recorded clone path, false without .git, true with .git', async () => {
    expect(await isCloned(null, root)).toBe(false);
    expect(await isCloned(root, root)).toBe(false);
    await mkdir(join(root, '.git'));
    expect(await isCloned(root, root)).toBe(true);
    expect(await isCloned(null, root)).toBe(false);
  });

  it('is false when the root itself does not exist', async () => {
    expect(await isCloned(join(base, 'nope'), join(base, 'nope'))).toBe(false);
  });
});

describe('read cost (NFR-01)', () => {
  it('reads and counts ~20k tokens of docs from local disk in under 500 ms (soft bound)', async () => {
    const tokenizer = new TiktokenTokenizer();
    tokenizer.count('warm up'); // BPE load is a one-time process cost, not per run
    const paths = Array.from({ length: 10 }, (_, i) => `docs/d${i}.md`);
    const body = `# Doc\n${Array.from({ length: 2_000 }, (_, i) => `word${i % 50}`).join(' ')}\n`;
    for (const p of paths) await put(p, body);

    const start = performance.now();
    let total = 0;
    for (const p of paths) {
      const read = await readDoc(root, p);
      expect(read.ok).toBe(true);
      if (read.ok) total += tokenizer.count(read.content);
    }
    const elapsed = performance.now() - start;

    expect(total).toBeGreaterThanOrEqual(20_000);
    expect(elapsed).toBeLessThan(500);
  });
});
