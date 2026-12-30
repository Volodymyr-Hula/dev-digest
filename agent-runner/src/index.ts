/**
 * @devdigest/agent-runner: the CI entry. `ncc` bundles it into `dist/index.js`, which the
 * generated workflow runs as `node .devdigest/runner/index.js`.
 *
 * It runs `main()` unconditionally. An "is this the executed file?" guard that does not match
 * ends the job green without a review. Tests import `main.ts`, never this file.
 */
// The openai SDK imports this module lazily, and ncc would emit it as a second chunk that the
// export does not ship. Importing it here keeps the bundle one file (`pnpm smoke` checks that).
import '../../reviewer-core/node_modules/formdata-node/lib/esm/fileFromPath.js';
import { main } from './main.js';
import { redactSecrets } from './run.js';

// Fail closed: an exit before `main` settles must not look like a passed review.
process.exitCode = 1;

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error('[agent-runner] fatal error:', redactSecrets(String(err), process.env));
  },
);
