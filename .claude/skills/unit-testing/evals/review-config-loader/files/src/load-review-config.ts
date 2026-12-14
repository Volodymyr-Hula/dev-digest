import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_CONFIG, normalizeConfig, type ReviewConfig } from './normalize.js';

export const CONFIG_FILE = '.devdigest.json';

export async function loadReviewConfig(repoDir: string): Promise<ReviewConfig> {
  let config: ReviewConfig;
  try {
    const text = await readFile(join(repoDir, CONFIG_FILE), 'utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`${CONFIG_FILE} is not valid JSON`);
    }
    config = normalizeConfig(parsed);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') config = { ...DEFAULT_CONFIG, ignore: [] };
    else throw err;
  }

  const envMax = process.env.DEVDIGEST_MAX_FINDINGS;
  if (envMax !== undefined) {
    const n = Number(envMax);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`DEVDIGEST_MAX_FINDINGS must be a positive integer, got "${envMax}"`);
    config = { ...config, maxFindings: Math.min(n, 100) };
  }
  return config;
}
