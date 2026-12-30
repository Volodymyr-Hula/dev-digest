import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunnerBundle, RunnerBundleSource } from '../../modules/ci/types.js';

/** ncc writes a package.json only for an ESM build. */
const DEFAULT_PACKAGE_JSON = '{"type":"commonjs"}\n';

/** The `agent-runner` built in this checkout. Read on every call, so a rebuild needs no restart. */
export class LocalRunnerBundleSource implements RunnerBundleSource {
  constructor(private readonly distDir: string) {}

  async read(): Promise<RunnerBundle | null> {
    const script = await this.readIfPresent('index.js');
    if (script === null) return null;
    const packageJson = (await this.readIfPresent('package.json')) ?? DEFAULT_PACKAGE_JSON;
    const hash = createHash('sha256').update(script).update('\0').update(packageJson).digest('hex');
    return { script, packageJson, size: Buffer.byteLength(script, 'utf8'), hash };
  }

  private async readIfPresent(file: string): Promise<string | null> {
    try {
      return await readFile(join(this.distDir, file), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }
}
