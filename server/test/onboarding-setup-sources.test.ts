import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  discoverSetupSources,
  isCloned,
  scanTodos,
} from '../src/modules/onboarding/setup-sources.js';

/**
 * Setup-file discovery on a real temp dir (SPEC-02 AC-060, AC-071, EC-08, EC-09):
 * name patterns, root + ONE level below, cap 20, contained reads, `isCloned`,
 * TODO/FIXME scan.
 */

let base: string;
let root: string;
let outside: string;

async function put(rel: string, text = `content of ${rel}`, dir = root) {
  const file = join(dir, rel);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}

const paths = async () => (await discoverSetupSources(root)).map((s) => s.path).sort();

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'devdigest-onboarding-'));
  root = join(base, 'clone');
  outside = join(base, 'outside');
  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('discoverSetupSources — AC-060 name patterns', () => {
  it('reads the listed root files and ignores everything else', async () => {
    const wanted = [
      'README.md',
      'README',
      'CONTRIBUTING.md',
      'package.json',
      'Makefile',
      'docker-compose.yml',
      'docker-compose.override.yaml',
      'compose.yaml',
      'compose.dev.yml',
      '.env.example',
      '.nvmrc',
      '.tool-versions',
    ];
    const ignored = ['index.ts', 'LICENSE', 'tsconfig.json', 'Dockerfile', '.env', 'notes.md', 'docker.yml'];
    for (const f of [...wanted, ...ignored]) await put(f);

    expect(await paths()).toEqual([...wanted].sort());
  });

  it('lists lockfiles by name only, without their content', async () => {
    for (const f of ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lockb']) {
      await put(f, 'LOCKFILE_BODY '.repeat(100));
    }
    const out = await discoverSetupSources(root);
    expect(out.map((s) => s.path).sort()).toEqual(['bun.lockb', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']);
    expect(out.every((s) => s.content === '')).toBe(true);
  });

  it('returns the file content as read from the clone', async () => {
    await put('package.json', '{"scripts":{"dev":"next dev"}}');
    expect(await discoverSetupSources(root)).toEqual([
      { path: 'package.json', content: '{"scripts":{"dev":"next dev"}}' },
    ]);
  });

  it('returns nothing for an empty clone or a missing directory', async () => {
    expect(await discoverSetupSources(root)).toEqual([]);
    expect(await discoverSetupSources(join(base, 'nope'))).toEqual([]);
  });
});

describe('discoverSetupSources — one level below the root (EC-09)', () => {
  it('keeps package.json and README* one level below, not deeper, not other files', async () => {
    await put('package.json');
    await put('apps/package.json');
    await put('apps/README.md');
    await put('apps/Makefile');
    await put('apps/index.ts');
    await put('apps/web/package.json'); // two levels below: NOT a setup source
    await put('apps/web/sub/package.json');
    await put('packages/ui/README.md');

    expect(await paths()).toEqual(['apps/README.md', 'apps/package.json', 'package.json']);
  });

  it('never enters .git or node_modules', async () => {
    await put('.git/README.md');
    await put('.git/package.json');
    await put('node_modules/package.json');
    await put('node_modules/README.md');
    await put('src/package.json');
    expect(await paths()).toEqual(['src/package.json']);
  });
});

describe('discoverSetupSources — cap of 20 (NFR-02)', () => {
  it('keeps at most 20 files out of 27 candidates, root files first', async () => {
    await put('README.md');
    await put('package.json');
    for (let i = 0; i < 25; i += 1) await put(`pkg-${String(i).padStart(2, '0')}/package.json`);

    const out = await discoverSetupSources(root);
    expect(out).toHaveLength(20);
    const kept = out.map((s) => s.path);
    expect(kept).toContain('README.md');
    expect(kept).toContain('package.json');
    expect(new Set(kept).size).toBe(20);
  });
});

describe('discoverSetupSources — contained reads (AC-066, security)', () => {
  it('does not read a root symlink pointing outside the clone', async () => {
    await put('secret.txt', 'TOP_SECRET_OUTSIDE', outside);
    await symlink(join(outside, 'secret.txt'), join(root, 'README.md'));
    await symlink(join(outside, 'secret.txt'), join(root, 'package.json'));
    await put('Makefile', 'all:\n\techo ok');

    const out = await discoverSetupSources(root);
    expect(out.map((s) => s.path)).toEqual(['Makefile']);
    expect(JSON.stringify(out)).not.toContain('TOP_SECRET_OUTSIDE');
  });

  it('does not follow a directory symlink to look for nested setup files', async () => {
    await put('package.json', '{"name":"OUTSIDE_PKG"}', outside);
    await symlink(outside, join(root, 'linked'), 'dir');
    await put('package.json', '{"name":"root"}');

    const out = await discoverSetupSources(root);
    expect(out.map((s) => s.path)).toEqual(['package.json']);
    expect(JSON.stringify(out)).not.toContain('OUTSIDE_PKG');
  });

  it('skips a setup file bigger than the read cap', async () => {
    await put('README.md', 'x'.repeat(300_000));
    await put('Makefile');
    expect(await paths()).toEqual(['Makefile']);
  });
});

describe('isCloned', () => {
  it('is true only when the directory holds a .git entry', async () => {
    expect(await isCloned(root)).toBe(false);
    await mkdir(join(root, '.git'));
    expect(await isCloned(root)).toBe(true);
    expect(await isCloned(join(base, 'missing'))).toBe(false);
  });
});

describe('scanTodos (AC-071)', () => {
  const file = (path: string, ...lines: string[]) => ({ path, content: lines.join('\n') });

  it('collects TODO and FIXME lines with path and 1-based line number, in file then line order', () => {
    const out = scanTodos([
      file('src/a.ts', 'const a = 1;', '  // TODO: tidy this', 'const b = 2;', '// FIXME flaky'),
      file('README.md', 'no marks here', '- TODO write docs'),
    ]);
    expect(out).toEqual([
      { path: 'src/a.ts', line: 2, text: '// TODO: tidy this' },
      { path: 'src/a.ts', line: 4, text: '// FIXME flaky' },
      { path: 'README.md', line: 2, text: '- TODO write docs' },
    ]);
  });

  it('keeps at most 30 lines across all files and cuts each line to 200 characters', () => {
    const noisy = Array.from({ length: 50 }, (_, i) => `// TODO item ${i}`);
    const out = scanTodos([file('a.ts', ...noisy), file('b.ts', '// TODO never reached')]);
    expect(out).toHaveLength(30);
    expect(out.every((t) => t.path === 'a.ts')).toBe(true);

    const long = scanTodos([file('c.ts', `// TODO ${'y'.repeat(500)}`)]);
    expect(long[0]!.text).toHaveLength(200);
  });

  it('handles CRLF files and files without marks', () => {
    const out = scanTodos([{ path: 'w.ts', content: 'a\r\n// TODO win\r\nb\r\n' }, file('none.ts', 'plain')]);
    expect(out).toEqual([{ path: 'w.ts', line: 2, text: '// TODO win' }]);
  });
});
