import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { buildWorkflow, type WorkflowAgent } from '../src/modules/ci/workflow.js';

/**
 * The one workflow of a target repository, checked by structure
 * (specs/export-to-ci.md AC-026, AC-040..AC-046, AC-048, AC-053, AC-056, AC-057, EC-01, EC-02, NFR-02).
 */

interface Step {
  name?: string;
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  [key: string]: unknown;
}
interface Job {
  name: string;
  if: string;
  permissions: Record<string, string>;
  steps: Step[];
  [key: string]: unknown;
}
interface Workflow {
  on: Record<string, { types: string[] }>;
  permissions: unknown;
  jobs: Record<string, Job>;
  [key: string]: unknown;
}

const SECURITY: WorkflowAgent = { slug: 'security', triggers: ['opened', 'synchronize'], postAs: 'github_review' };
const STYLE: WorkflowAgent = { slug: 'style', triggers: ['reopened'], postAs: 'none' };
const DOCS: WorkflowAgent = { slug: 'docs', triggers: ['opened'], postAs: 'pr_comment' };
const ALL = [SECURITY, STYLE, DOCS];

const render = (agents: WorkflowAgent[], branch = 'main') => buildWorkflow(agents, branch);
const load = (agents: WorkflowAgent[], branch?: string) => parse(render(agents, branch)) as Workflow;
const jobsOf = (agents: WorkflowAgent[]) => Object.values(load(agents).jobs);
const stepUsing = (job: Job, action: string) => job.steps.find((s) => s.uses?.startsWith(`${action}@`))!;
const runnerStep = (job: Job) => job.steps.find((s) => s.run === 'node .devdigest/runner/index.js')!;

/** Every string value of the parsed document with the keys that lead to it. */
function strings(node: unknown, at: string[] = []): { at: string[]; value: string }[] {
  if (typeof node === 'string') return [{ at, value: node }];
  if (node === null || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([k, v]) => strings(v, [...at, k]));
}

describe('jobs and trigger', () => {
  it('AC-026: has one job per installed agent, each running its own manifest', () => {
    const wf = load([SECURITY, STYLE]);

    // Two agents of one repository share one file with two jobs.
    expect(Object.keys(wf.jobs).sort()).toEqual(['review-security', 'review-style']);
    // Each job tells the runner which agent it is and how that agent publishes.
    expect(
      Object.values(wf.jobs).map((j) => [runnerStep(j).env!.DEVDIGEST_AGENT_SLUG, runnerStep(j).env!.DEVDIGEST_POST_AS]),
    ).toEqual([
      ['security', 'github_review'],
      ['style', 'none'],
    ]);
  });

  it('AC-026: the text does not depend on the order the installations are listed in', () => {
    // A different database order must not look like a changed workflow.
    expect(render([DOCS, STYLE, SECURITY])).toBe(render([SECURITY, DOCS, STYLE]));
  });

  it('AC-042: pull_request is the only trigger, with the union of the selected events', () => {
    // No push, schedule, workflow_dispatch or pull_request_target.
    expect(Object.keys(load(ALL).on)).toEqual(['pull_request']);
    // Events are shared by all jobs; no path filter narrows them.
    expect(load(ALL).on.pull_request).toEqual({
      branches: ['main'],
      types: ['opened', 'synchronize', 'reopened'],
    });
    // A lone agent gets exactly the events it chose.
    expect(load([STYLE]).on.pull_request.types).toEqual(['reopened']);
    // The privileged trigger appears nowhere in the file.
    expect(render(ALL)).not.toContain('pull_request_target');
  });

  it('G-03: runs only for pull requests into the default branch, so a check cannot be earned on another base', () => {
    // Otherwise a PR into a branch without DevDigest files gets a green check and keeps it when retargeted.
    expect(load(ALL, 'trunk').on.pull_request).toMatchObject({ branches: ['trunk'] });
    // A branch name is a glob there: its special characters match literally, and YAML keeps it one string.
    expect(load(ALL, 'release/v1+x!: #y').on.pull_request).toMatchObject({
      branches: ['release/v1\\+x\\!: #y'],
    });
  });

  it('AC-056: the check name comes from the slug and survives other exports and a rename', () => {
    const alone = load([SECURITY]).jobs['review-security']!;
    const later = load([{ ...SECURITY, triggers: ['reopened'], postAs: 'none' }, STYLE, DOCS]).jobs['review-security']!;

    // The name a user marks as required.
    expect(alone.name).toBe('DevDigest review (security)');
    // Adding agents or changing settings keeps the same job id and name.
    expect(later.name).toBe(alone.name);
    // The agent's display name is not part of the workflow, whatever it contains.
    const renamed = { ...SECURITY, name: 'Renamed ${{ secrets.OPENROUTER_API_KEY }}\nrun: id' };
    expect(render([renamed])).toBe(render([SECURITY]));
  });

  it.each(['123', 'null', 'true', 'on', '1-e5'])('AC-050: the slug "%s" stays a string everywhere', (slug) => {
    const job = load([{ ...SECURITY, slug }]).jobs[`review-${slug}`]!;

    // A slug that looks like a YAML scalar still names the job and selects the manifest.
    expect(job.name).toBe(`DevDigest review (${slug})`);
    expect(runnerStep(job).env!.DEVDIGEST_AGENT_SLUG).toBe(slug);
  });
});

describe('workflow safety', () => {
  it('AC-040 / NFR-02: every job checks out the base commit first, without keeping credentials', () => {
    for (const job of jobsOf(ALL)) {
      const checkouts = job.steps.filter((s) => s.uses?.startsWith('actions/checkout@'));

      // One checkout, before anything from the tree is used.
      expect(checkouts).toEqual([job.steps[0]]);
      // Base commit of the PR, so the PR's own code is never run; no token left in .git/config.
      expect(job.steps[0]!.with).toEqual({
        ref: '${{ github.event.pull_request.base.sha }}',
        'persist-credentials': false,
      });
    }
  });

  it('AC-045 / EC-01 / EC-02: jobs run only for branches of the same repository, compared by name', () => {
    for (const job of jobsOf(ALL)) {
      // PRs from other repositories are skipped; a forked target repository still works.
      expect(job.if).toBe('github.event.pull_request.head.repo.full_name == github.repository');
    }
    // GitHub's fork flag is true inside a forked demo repository, so it is not used.
    expect(render(ALL)).not.toContain('.fork');
  });

  it('AC-043 / AC-044: grants read contents plus pull requests by publishing option, nothing else', () => {
    const wf = load(ALL);

    // Nothing is granted at workflow level.
    expect(wf.permissions).toEqual({});
    // Writing to pull requests is granted only where the agent posts something.
    expect(Object.fromEntries(Object.entries(wf.jobs).map(([id, j]) => [id, j.permissions]))).toEqual({
      'review-security': { contents: 'read', 'pull-requests': 'write' },
      'review-docs': { contents: 'read', 'pull-requests': 'write' },
      'review-style': { contents: 'read', 'pull-requests': 'read' },
    });
    // With "None (exit code only)" alone, no write permission exists anywhere.
    expect(strings(load([STYLE])).filter((s) => s.value === 'write')).toEqual([]);
  });

  it('AC-041 / NFR-02: uses only the three official actions, pinned to a commit with a version comment', () => {
    const text = render(ALL);
    const lines = text.split('\n').filter((l) => /\buses\b/.test(l));
    const parsedUses = jobsOf(ALL).flatMap((j) => j.steps.filter((s) => s.uses !== undefined));

    // Three pinned actions per job; no line escapes the parsed steps and no reusable workflow is called.
    expect(lines).toHaveLength(9);
    expect(parsedUses).toHaveLength(9);
    for (const line of lines) {
      // Allow-listed action, full 40-hex SHA, then the version in a comment.
      expect(line).toMatch(
        /^ +uses: actions\/(checkout|setup-node|upload-artifact)@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
      );
    }
    for (const job of jobsOf(ALL)) {
      // The review itself is the exported runner, not a third-party review action.
      expect(runnerStep(job)).toBeDefined();
      expect(job.uses).toBeUndefined();
    }
  });

  it('AC-048: the model key is in the environment of the runner step only', () => {
    const wf = load(ALL);
    const found = strings(wf)
      .filter((s) => s.value.includes('secrets.') || s.value.includes('OPENROUTER_API_KEY'))
      .map((s) => ({ path: s.at.join('.'), value: s.value }));
    const expected = Object.entries(wf.jobs).map(([id, job]) => ({
      path: `jobs.${id}.steps.${job.steps.indexOf(runnerStep(job))}.env.OPENROUTER_API_KEY`,
      value: '${{ secrets.OPENROUTER_API_KEY }}',
    }));

    // One reference per job, none at workflow level, job level or in another step.
    expect(found).toEqual(expected);
    // No job hands all secrets to anything.
    expect(render(ALL)).not.toContain('secrets: inherit');
  });

  it('NFR-10: no expression is expanded inside shell text', () => {
    const runs = jobsOf(ALL).flatMap((j) => j.steps.flatMap((s) => (s.run === undefined ? [] : [s.run])));

    // Both shell steps of each job are inspected.
    expect(runs).toHaveLength(6);
    // Event data reaches scripts only through env, never by text substitution.
    for (const run of runs) expect(run).not.toContain('${{');
  });
});

describe('runner step and result upload', () => {
  it('AC-053: passes the protocol environment with the chosen publishing option', () => {
    for (const [slug, postAs] of [
      ['a', 'github_review'],
      ['b', 'pr_comment'],
      ['c', 'none'],
    ] as const) {
      const job = load([{ slug, triggers: ['opened'], postAs }]).jobs[`review-${slug}`]!;

      // Exactly the variables the runner reads (plan: workflow, runner and sync protocol).
      expect(runnerStep(job).env).toEqual({
        DEVDIGEST_AGENT_SLUG: slug,
        DEVDIGEST_POST_AS: postAs,
        DEVDIGEST_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
        DEVDIGEST_RESULT_PATH: '${{ runner.temp }}/devdigest-result.json',
        PR_NUMBER: '${{ github.event.pull_request.number }}',
        GITHUB_TOKEN: '${{ github.token }}',
        OPENROUTER_API_KEY: '${{ secrets.OPENROUTER_API_KEY }}',
      });
      // A gate failure must fail the job, so the step's exit code is not swallowed (AC-054).
      expect(runnerStep(job)['continue-on-error']).toBeUndefined();
      expect(job['continue-on-error']).toBeUndefined();
    }
  });

  it('AC-057: uploads the result after the runner step even when the gate failed the job', () => {
    for (const [id, job] of Object.entries(load(ALL).jobs)) {
      const upload = stepUsing(job, 'actions/upload-artifact');
      const slug = id.replace('review-', '');

      // The upload comes after the review.
      expect(job.steps.indexOf(upload)).toBeGreaterThan(job.steps.indexOf(runnerStep(job)));
      // always() runs it after a failed step; the only other condition is that the setup exists.
      expect(upload.if).toBe("always() && steps.setup.outputs.ready == 'true'");
      // The sync looks for this step name and this per-agent, per-attempt artifact name.
      expect(upload.name).toBe('Upload DevDigest result');
      expect(upload.with).toMatchObject({
        name: `devdigest-result-${slug}-\${{ github.run_attempt }}`,
        // Outside the workspace, so a committed file can never be uploaded as a result.
        path: '${{ runner.temp }}/devdigest-result.json',
      });
    }
  });

  it('AC-046: every step after the setup check is skipped unless the setup is ready', () => {
    for (const job of jobsOf(ALL)) {
      const at = job.steps.findIndex((s) => s.id === 'setup');

      // Only the checkout precedes the check.
      expect(at).toBe(1);
      // Without the manifest on the base commit nothing else runs, so the job ends green.
      for (const step of job.steps.slice(at + 1)) {
        expect(step.if).toContain("steps.setup.outputs.ready == 'true'");
      }
    }
  });
});

/** `sh` from PATH, or the one Git for Windows installs. */
const SH = ['sh', 'C:\\Program Files\\Git\\bin\\sh.exe'].find(
  (candidate) => spawnSync(candidate, ['-c', 'exit 0']).status === 0,
);

describe('the setup check script', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  async function runGuard(script: string, present: string[]) {
    const dir = await mkdtemp(path.join(tmpdir(), 'devdigest-guard-'));
    dirs.push(dir);
    for (const file of present) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
      await writeFile(path.join(dir, file), 'x\n');
    }
    await writeFile(path.join(dir, 'guard.sh'), script);
    await writeFile(path.join(dir, 'out.txt'), '');
    // `-e` as on GitHub's default shell: any failing command fails the step.
    const res = spawnSync(SH!, ['-e', 'guard.sh'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_OUTPUT: 'out.txt' },
    });
    return {
      status: res.status,
      stdout: res.stdout,
      output: (await readFile(path.join(dir, 'out.txt'), 'utf8')).trim(),
    };
  }

  it.skipIf(!SH)('AC-046 / EC-04: succeeds with a notice until manifest and runner are on the base commit', async () => {
    const script = load([SECURITY, STYLE]).jobs['review-security']!.steps.find((s) => s.id === 'setup')!.run!;
    const manifest = '.devdigest/agents/security.yaml';
    const runner = '.devdigest/runner/index.js';

    const ready = await runGuard(script, [manifest, runner]);
    // Both files present: the review goes ahead, with no notice.
    expect(ready).toMatchObject({ status: 0, output: 'ready=true' });
    expect(ready.stdout).not.toContain('::notice::');

    for (const present of [
      [runner], // no manifest: the setup PR itself
      [runner, '.devdigest/agents/style.yaml'], // only another agent's manifest
      [manifest], // no runner
      [],
    ]) {
      const result = await runGuard(script, present);
      // The step succeeds, so the check is green, and the later steps are switched off.
      expect(result, present.join(',')).toMatchObject({ status: 0, output: 'ready=false' });
      // The notice says when the review starts.
      expect(result.stdout, present.join(',')).toMatch(/::notice::.*setup PR is merged/);
    }
  });
});
