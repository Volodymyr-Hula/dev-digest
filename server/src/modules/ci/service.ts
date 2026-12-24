import { parse as parseYaml } from 'yaml';
import {
  CiTrigger,
  type CiExport,
  type CiExportInput,
  type CiInstallation,
  type CiPreview,
  type CiPreviewInput,
  type CiRun,
  type CiRunsQuery,
  type GitHubClient,
} from '@devdigest/shared';
import type { AgentRow, CiInstallationRow, RepoRow, SkillRow } from '../../db/rows.js';
import { safeDbError } from '../../platform/db-error.js';
import {
  AppError,
  ConflictError,
  ExternalServiceError,
  NotFoundError,
  ValidationError,
} from '../../platform/errors.js';
import { agentFiles, bundleFiles, filesHash, textHash, toCiFiles, zipBase64 } from './bundle.js';
import type { BundleFile } from './bundle.js';
import {
  CI_BRANCH,
  CI_PR_TITLE,
  MODEL_KEY_SECRET,
  WORKFLOW_PATH,
  WORKFLOW_VERSION,
} from './constants.js';
import { githubReason, httpStatus, repoRef, toCiInstallation, toCiRun } from './helpers.js';
import type { CiRepository } from './repository.js';
import { toSlug, uniqueSlug } from './slug.js';
import type { CiAgentReads, RunnerBundle, RunnerBundleSource } from './types.js';
import { buildWorkflow } from './workflow.js';

export interface CiServiceDeps {
  repo: CiRepository;
  agents: CiAgentReads;
  runner: RunnerBundleSource;
  github: () => Promise<GitHubClient>;
}

interface ExportPlan {
  slug: string;
  /** Installations of the target repository, this agent's included. */
  installed: CiInstallationRow[];
  /** The agent's own files. */
  own: BundleFile[];
  workflow: string;
}

const PR_BODY = `Adds the DevDigest review workflow.

Before merging, add the Actions secret \`${MODEL_KEY_SECRET}\` to this repository. Reviews start with the pull requests opened or updated after the merge.`;

export class CiService {
  /** One export at a time per repository: two would build on the same branch head. */
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: CiServiceDeps) {}

  async preview(workspaceId: string, agentId: string, input: CiPreviewInput): Promise<CiPreview> {
    const { agent, target } = await this.load(workspaceId, agentId, input.repo);
    const runner = await this.requireRunner();
    const branch = await this.currentDefaultBranch(target);
    const plan = await this.plan(workspaceId, agent, target, input, branch);
    return {
      slug: plan.slug,
      files: toCiFiles(bundleFiles(plan.own, runner, plan.workflow)),
      workflow_differs: await this.workflowDiffers(target.fullName, plan.installed),
    };
  }

  async export(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExport> {
    const { agent, target } = await this.load(workspaceId, agentId, input.repo);
    const runner = await this.requireRunner();
    return this.locked(`${workspaceId}:${target.fullName}`, async () => {
      const attempt = () => this.deliver(workspaceId, agent, target, runner, input);
      try {
        return await attempt();
      } catch (err) {
        // Another writer took the slug; the next attempt derives a free one.
        if (safeDbError(err)?.constraint !== 'ci_installations_slug_uq') throw err;
        return attempt();
      }
    });
  }

  async listInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    const agent = await this.requireAgent(workspaceId, agentId);
    const rows = await this.deps.repo.listByAgent(workspaceId, agentId);
    if (rows.length === 0) return [];
    const runner = await this.deps.runner.read();
    const skills = await this.skillsOf(agent.id);
    const lastRuns = await this.deps.repo.latestRuns(
      workspaceId,
      rows.map((r) => r.id),
    );
    const out: CiInstallation[] = [];
    for (const row of rows) {
      const target = await this.deps.repo.findRepo(workspaceId, row.repo);
      const memory = target ? await this.deps.repo.repoMemory(workspaceId, target.id) : [];
      const outdated =
        filesHash(agentFiles(row.slug, agent, skills, memory)) !== row.bundleHash ||
        row.workflowVersion !== WORKFLOW_VERSION ||
        (runner !== null && runner.hash !== row.runnerHash);
      out.push(toCiInstallation(row, { outdated, lastRun: lastRuns.get(row.id) }));
    }
    return out;
  }

  async listRuns(workspaceId: string, query: CiRunsQuery): Promise<CiRun[]> {
    const rows = await this.deps.repo.listRuns(workspaceId, query);
    return rows.map((r) => toCiRun(r.run, r.repoId));
  }

  private async requireAgent(workspaceId: string, agentId: string): Promise<AgentRow> {
    const agent = await this.deps.agents.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  private async load(
    workspaceId: string,
    agentId: string,
    repo: string,
  ): Promise<{ agent: AgentRow; target: RepoRow }> {
    const agent = await this.requireAgent(workspaceId, agentId);
    // Before anything touches GitHub or the disk (AC-006).
    if (agent.provider !== 'openrouter') {
      throw new ConflictError('Export to CI needs an agent that uses the OpenRouter provider.');
    }
    const target = await this.deps.repo.findRepo(workspaceId, repo);
    if (!target) throw new NotFoundError('Repository not found');
    return { agent, target };
  }

  private async requireRunner(): Promise<RunnerBundle> {
    const runner = await this.deps.runner.read();
    if (!runner) {
      throw new AppError(
        'runner_not_built',
        'The CI runner is not built. Run "npm ci" in reviewer-core/, then "pnpm install && pnpm build" in agent-runner/.',
        503,
      );
    }
    return runner;
  }

  private async skillsOf(agentId: string): Promise<SkillRow[]> {
    return (await this.deps.agents.linkedSkills(agentId)).map((l) => l.skill);
  }

  /** This agent with the request's settings, every other installed agent with its stored ones. */
  private async plan(
    workspaceId: string,
    agent: AgentRow,
    target: RepoRow,
    input: CiPreviewInput,
    defaultBranch: string,
  ): Promise<ExportPlan> {
    const installed = await this.deps.repo.listByRepo(workspaceId, target.fullName);
    const mine = installed.find((i) => i.agentId === agent.id);
    const slug =
      mine?.slug ??
      uniqueSlug(toSlug(agent.name, 'agent'), new Set(installed.map((i) => i.slug)));
    const memory = await this.deps.repo.repoMemory(workspaceId, target.id);
    const own = agentFiles(slug, agent, await this.skillsOf(agent.id), memory);
    const others = installed
      .filter((i) => i.agentId !== agent.id)
      .map((i) => ({ slug: i.slug, triggers: i.triggers, postAs: i.postAs }));
    const workflow = buildWorkflow(
      [...others, { slug, triggers: input.triggers, postAs: input.post_as }],
      defaultBranch,
    );
    return { slug, installed, own, workflow };
  }

  private async deliver(
    workspaceId: string,
    agent: AgentRow,
    target: RepoRow,
    runner: RunnerBundle,
    input: CiExportInput,
  ): Promise<CiExport> {
    if (input.workflow !== undefined) assertYaml(input.workflow);
    // A PR needs GitHub anyway; a zip falls back to the imported value.
    const github = input.action === 'open_pr' ? await this.deps.github() : null;
    const branch = github
      ? await onGitHub(() => github.getDefaultBranch(repoRef(target.fullName)))
      : await this.currentDefaultBranch(target);
    assertDefaultBase(input.base, branch);
    const plan = await this.plan(workspaceId, agent, target, input, branch);
    const workflow = input.workflow ?? plan.workflow;
    const files = bundleFiles(plan.own, runner, workflow);

    let prUrl: string | null = null;
    let zip: string | null = null;
    if (github) {
      prUrl = await this.openSetupPr(github, target.fullName, files, branch);
    } else {
      zip = zipBase64(files);
    }

    const row = await this.deps.repo.saveInstallation({
      workspaceId,
      agentId: agent.id,
      repo: target.fullName,
      targetType: input.target,
      slug: plan.slug,
      state: 'pending',
      agentVersion: agent.version,
      workflowVersion: WORKFLOW_VERSION,
      triggers: CiTrigger.options.filter((t) => input.triggers.includes(t)),
      postAs: input.post_as,
      prUrl,
      bundleHash: filesHash(plan.own),
      runnerHash: runner.hash,
      workflowHash: textHash(workflow),
    });
    const lastRuns = await this.deps.repo.latestRuns(workspaceId, [row.id]);
    return {
      installation: toCiInstallation(row, { outdated: false, lastRun: lastRuns.get(row.id) }),
      files: toCiFiles(files),
      pr_url: prUrl,
      zip_base64: zip,
    };
  }

  /** One commit on `devdigest/ci` and the setup PR for it; returns the PR URL. */
  private async openSetupPr(
    github: GitHubClient,
    repo: string,
    files: BundleFile[],
    base: string,
  ): Promise<string> {
    const ref = repoRef(repo);
    const open = await onGitHub(() => github.findOpenPr(ref, CI_BRANCH));
    await onGitHub(() =>
      github.commitFiles(ref, {
        branch: CI_BRANCH,
        base,
        message: CI_PR_TITLE,
        files,
        // Without an open PR a leftover branch is rebuilt from the default branch (AC-024).
        startFrom: open ? 'branch' : 'base',
      }),
    );
    if (open) return open.url;
    return onGitHub(async () => {
      try {
        const pr = { title: CI_PR_TITLE, head: CI_BRANCH, base, body: PR_BODY };
        return (await github.openPullRequest(ref, pr)).url;
      } catch (err) {
        // 422 can mean the PR exists by now (a retried request).
        const existing =
          httpStatus(err) === 422 ? await github.findOpenPr(ref, CI_BRANCH) : null;
        if (!existing) throw err;
        return existing.url;
      }
    });
  }

  /** GitHub's default branch; the imported one when GitHub cannot be read. */
  private async currentDefaultBranch(target: RepoRow): Promise<string> {
    try {
      const github = await this.deps.github();
      return await github.getDefaultBranch(repoRef(target.fullName));
    } catch {
      return target.defaultBranch;
    }
  }

  /** null when GitHub could not be read, for example without a token. */
  private async workflowDiffers(
    repo: string,
    installed: CiInstallationRow[],
  ): Promise<boolean | null> {
    try {
      const github = await this.deps.github();
      const ref = repoRef(repo);
      const branch = await github.getDefaultBranch(ref);
      const current = await github.getFileText(ref, WORKFLOW_PATH, branch);
      if (current === null) return false;
      const hash = textHash(current);
      return !installed.some((i) => i.workflowHash === hash);
    } catch {
      return null;
    }
  }

  private async locked<T>(key: string, job: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(job);
    this.locks.set(key, next);
    try {
      return await next;
    } finally {
      if (this.locks.get(key) === next) this.locks.delete(key);
    }
  }
}

function assertYaml(text: string): void {
  try {
    parseYaml(text);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'parse error';
    throw new ValidationError(`The workflow is not valid YAML: ${reason}`);
  }
}

function assertDefaultBase(requested: string | undefined, defaultBranch: string): void {
  if (requested !== undefined && requested !== defaultBranch) {
    throw new ValidationError(`The setup PR goes into the default branch "${defaultBranch}" only.`);
  }
}

/** A failed GitHub call becomes a 502 that states GitHub's reason (AC-033). */
async function onGitHub<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new ExternalServiceError(githubReason(err), { status: httpStatus(err) });
  }
}
