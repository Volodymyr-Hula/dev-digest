// Runs the built bundle the way the exported workflow does. Builds nothing: `pnpm build` first.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const bundle = path.join(dist, 'index.js');
if (!existsSync(bundle)) {
  console.error(`smoke: ${bundle} not found. Run "pnpm build" first.`);
  process.exit(1);
}

const emittedPackage = path.join(dist, 'package.json');
const runnerPackage = existsSync(emittedPackage)
  ? readFileSync(emittedPackage, 'utf8')
  : '{"type":"commonjs"}\n';

const failures = [];
function check(name, problem) {
  console.log(`${problem ? 'FAIL' : 'ok  '} ${name}${problem ? `: ${problem}` : ''}`);
  if (problem) failures.push(name);
}

// Only index.js is exported, so a second chunk would be missing in the target repository.
const chunks = readdirSync(dist, { recursive: true })
  .map(String)
  .filter((file) => /\.[cm]?js$/.test(file) && file !== 'index.js');
check('single chunk', chunks.length ? `dist/ also holds ${chunks.join(', ')}` : null);

/** `import`/`export`/`import.meta` do not compile as a classic script. */
function emittedFormat(source) {
  try {
    new vm.Script(source.replace(/^#!.*/, ''));
    return 'commonjs';
  } catch (err) {
    if (err instanceof SyntaxError) return 'module';
    throw err;
  }
}
const format = emittedFormat(readFileSync(bundle, 'utf8'));
const declared = JSON.parse(runnerPackage).type ?? 'commonjs';
check(
  `module type (${format})`,
  declared === format ? null : `the runner package.json says "${declared}"`,
);

// No secret of this process reaches the runner.
const cleanEnv = { PATH: process.env.PATH };
if (process.platform === 'win32') cleanEnv.SystemRoot = process.env.SystemRoot;

const slug = 'no-such-agent';
const cases = [
  { name: 'missing key is named', env: {}, expected: 'OPENROUTER_API_KEY' },
  {
    name: 'missing manifest is named',
    env: { OPENROUTER_API_KEY: 'sk-or-smoke-dummy', DEVDIGEST_AGENT_SLUG: slug },
    expected: path.join('.devdigest', 'agents', `${slug}.yaml`),
  },
];

function problemOf({ error, status, signal, stdout, stderr }, expected) {
  if (error) return `could not run node: ${error.message}`;
  const output = `${stdout}${stderr}`;
  if (status === 0 || !output.trim()) {
    return `exited without doing anything (exit code ${status}, ${output.length} characters of output)`;
  }
  if (status === null) return `killed by ${signal}`;
  return output.includes(expected) ? null : `output does not name ${expected}:\n${output.slice(0, 2000)}`;
}

const roots = [
  ['no package.json', null],
  ['type module', 'module'],
  ['type commonjs', 'commonjs'],
];
for (const [label, rootType] of roots) {
  const root = mkdtempSync(path.join(tmpdir(), 'devdigest-smoke-'));
  try {
    if (rootType) writeFileSync(path.join(root, 'package.json'), JSON.stringify({ type: rootType }));
    const runnerDir = path.join(root, '.devdigest', 'runner');
    mkdirSync(runnerDir, { recursive: true });
    copyFileSync(bundle, path.join(runnerDir, 'index.js'));
    writeFileSync(path.join(runnerDir, 'package.json'), runnerPackage);

    for (const { name, env, expected } of cases) {
      const result = spawnSync('node', ['.devdigest/runner/index.js'], {
        cwd: root,
        env: { ...cleanEnv, ...env },
        encoding: 'utf8',
        timeout: 60_000,
      });
      check(`[${label}] ${name}`, problemOf(result, expected));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (failures.length) {
  console.error(`smoke: ${failures.length} check(s) failed`);
  process.exitCode = 1;
}
