import path from 'node:path';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { runCi, type PostAs } from './run.js';

/**
 * Wires `runCi` to the real world and returns the process exit code. The runner reads
 * `process.env` itself: it runs in the target repository's CI, outside the server's DI graph
 * (see `agent-runner/CLAUDE.md`). `index.ts` is the only caller besides tests.
 */

function resolvePostAs(value: string | undefined): PostAs {
  if (value === 'github_review' || value === 'pr_comment' || value === 'none') return value;
  return 'github_review';
}

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<number> {
  // Checked first: a fork or Dependabot run has no Actions secrets, and the log must say why.
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    console.error(
      '[agent-runner] FAILED: OPENROUTER_API_KEY is empty or not set. Add it as an Actions secret of this repository.',
    );
    return 1;
  }

  const devdigestDir = env.DEVDIGEST_DIR ?? path.join(process.cwd(), '.devdigest');
  const resultPath = env.DEVDIGEST_RESULT_PATH ?? path.join(process.cwd(), 'devdigest-result.json');

  const result = await runCi({
    devdigestDir,
    env,
    llm: new OpenRouterProvider(apiKey),
    postAs: resolvePostAs(env.DEVDIGEST_POST_AS),
    resultPath,
    readFile: readFileSync,
    readDir: readdirSync,
    writeFile: writeFileSync,
  });

  if (result.artifact === null) {
    console.error(`[agent-runner] FAILED: ${result.error}`);
  } else {
    console.log(
      `[agent-runner] findings=${result.artifact.findings_count} blockers=${result.blockers} ` +
        `gateTriggered=${result.gateTriggered} posted=${result.posted.kind}`,
    );
  }
  return result.exitCode;
}
