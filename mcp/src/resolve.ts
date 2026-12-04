import type { ApiAgent, DevDigestApi } from './api.js';
import { ToolFailure } from './errors.js';

export async function resolveRepo(api: DevDigestApi, repo: string, signal?: AbortSignal) {
  const repos = await api.listRepos(signal);
  const found = repos.find((r) => r.full_name.toLowerCase() === repo.toLowerCase());
  if (!found) {
    const known = repos.slice(0, 10).map((r) => r.full_name);
    throw new ToolFailure(
      `Repo "${repo}" is not imported in DevDigest. Import it in the DevDigest UI first. ` +
        `Imported repos: ${known.length ? known.join(', ') : '(none)'}.`,
    );
  }
  return { repoId: found.id, fullName: found.full_name };
}

export async function resolvePull(api: DevDigestApi, repo: string, prNumber: number, signal?: AbortSignal) {
  const { repoId, fullName } = await resolveRepo(api, repo, signal);
  const pulls = await api.listPulls(repoId, signal);
  const pull = pulls.find((p) => p.number === prNumber);
  if (!pull?.id) {
    throw new ToolFailure(
      `PR #${prNumber} of ${fullName} is not synced in DevDigest. ` +
        'Open the repo in DevDigest so its PRs sync (a GitHub token is needed), then retry.',
    );
  }
  return { repoId, pullId: pull.id, fullName };
}

/** Matches an agent id exactly, or a name case-insensitively after trimming. */
export function resolveAgent(agents: ApiAgent[], input: string): ApiAgent {
  const wanted = input.trim();
  const agent = agents.find((a) => a.id === wanted || a.name.toLowerCase() === wanted.toLowerCase());
  if (!agent) {
    throw new ToolFailure(
      `Unknown agent "${input}". Valid agents: ${agents.map((a) => a.name).join(', ') || '(none)'}.`,
    );
  }
  if (!agent.enabled) {
    const enabled = agents.filter((a) => a.enabled).map((a) => a.name);
    throw new ToolFailure(
      `Agent "${agent.name}" is disabled in DevDigest. Enabled agents: ${enabled.join(', ') || '(none)'}.`,
    );
  }
  return agent;
}
