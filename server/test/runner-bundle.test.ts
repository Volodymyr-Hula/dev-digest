import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { LocalRunnerBundleSource } from '../src/adapters/runner-bundle/local.js';

/**
 * The runner an export commits is the one built in `agent-runner/dist`
 * (spec: specs/export-to-ci.md AC-019, AC-095).
 */
describe('LocalRunnerBundleSource', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'devdigest-runner-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const put = (file: string, text: string) => writeFile(join(dir, file), text, 'utf8');
  const read = () => new LocalRunnerBundleSource(dir).read();

  it('AC-019: is null while index.js is not built', async () => {
    // An empty dist directory means "not built".
    expect(await read()).toBeNull();

    await put('package.json', '{"type":"module"}\n');
    // A package.json alone is not a runner.
    expect(await read()).toBeNull();

    // Neither is a dist directory that does not exist at all.
    expect(await new LocalRunnerBundleSource(join(dir, 'missing')).read()).toBeNull();
  });

  it('defaults package.json to commonjs when the build emitted none', async () => {
    const script = '// runner — ünïcode\n';
    await put('index.js', script);

    const bundle = await read();

    // The built script is delivered unchanged.
    expect(bundle?.script).toBe(script);
    // Its size is in UTF-8 bytes, not characters.
    expect(bundle?.size).toBe(Buffer.byteLength(script, 'utf8'));
    // The module type is pinned so the target repository's own package.json cannot change it.
    expect(JSON.parse(bundle!.packageJson)).toEqual({ type: 'commonjs' });
  });

  it('uses the package.json the build emitted', async () => {
    await put('index.js', 'export {};\n');
    await put('package.json', '{"type":"module"}\n');

    // An ESM build needs its own module type next to the script.
    expect((await read())?.packageJson).toBe('{"type":"module"}\n');
  });

  it('AC-095: the hash changes with either file, on the same source instance', async () => {
    const source = new LocalRunnerBundleSource(dir);
    await put('index.js', 'console.log(1);\n');
    await put('package.json', '{"type":"commonjs"}\n');
    const first = (await source.read())!.hash;

    // Reading unchanged files again gives the same hash, or every installation would be outdated.
    expect((await source.read())!.hash).toBe(first);

    await put('index.js', 'console.log(2);\n');
    const rebuilt = (await source.read())!.hash;
    // A rebuilt script is seen without a restart.
    expect(rebuilt).not.toBe(first);

    await put('package.json', '{"type":"module"}\n');
    // A changed module type is a different runner too.
    expect((await source.read())!.hash).not.toBe(rebuilt);
  });
});
