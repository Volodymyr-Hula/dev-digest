import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inspect } from 'node:util';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';

/**
 * The Export-to-CI half of the Octokit adapter (specs/export-to-ci.md AC-021..AC-024,
 * AC-060, AC-062, NFR-01, NFR-03, EC-11; contract C-08). The real Octokit runs; only
 * `fetch`, the network boundary, is faked.
 */

// Third-party pacing only: Octokit spaces writes 1 s apart and retries 5xx with
// multi-second backoff by itself. Both are switched off; the adapter's own retry stays.
vi.mock('octokit', async (importOriginal) => {
  const real = await importOriginal<typeof import('octokit')>();
  return {
    ...real,
    Octokit: real.Octokit.defaults({ throttle: { enabled: false }, retry: { enabled: false } }),
  };
});

const TOKEN = 'ghp_SENTINELtoken0123456789';
const SIGNED_URL = 'https://blobs.example.test/artifact.zip?sig=SIGNED-SENTINEL';
const REPO = { owner: 'acme', name: 'web' };
const API = '/repos/acme/web';
const BRANCH = 'devdigest/ci';

const BASE_SHA = 'b'.repeat(40);
const BRANCH_SHA = 'c'.repeat(40);
const NEW_TREE = 'e'.repeat(40);
const NEW_COMMIT = 'f'.repeat(40);

interface Call {
  method: string;
  url: URL;
  /** Decoded pathname. */
  path: string;
  authorization: string | null;
  redirect: string | undefined;
  body: any;
}

let calls: Call[];
let handler: (call: Call) => Response;

beforeEach(() => {
  calls = [];
  handler = () => json({ message: 'unexpected request' }, 422);
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const call: Call = {
      method: init.method ?? 'GET',
      url,
      path: decodeURIComponent(url.pathname),
      authorization: new Headers(init.headers).get('authorization'),
      redirect: init.redirect,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return handler(call);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const client = () => new OctokitGitHubClient(TOKEN);

/** Everything a caller or a logger could read from a thrown error. */
const errorText = (err: unknown) => `${String(err)}\n${inspect(err, { depth: 8 })}`;

async function rejection(p: Promise<unknown>): Promise<Error> {
  return p.then(
    () => {
      throw new Error('expected a rejection');
    },
    (e: Error) => e,
  );
}

// ---- commitFiles ----------------------------------------------------------

/** A tiny Git Data API: `main` always exists, `devdigest/ci` only when asked. */
function gitHubRepo(opts: { branchExists: boolean; refFailure?: number; updateStatus?: number }) {
  const heads: Record<string, string> = { main: BASE_SHA };
  if (opts.branchExists) heads[BRANCH] = BRANCH_SHA;
  handler = ({ method, path }) => {
    if (method === 'GET' && path.startsWith(`${API}/git/ref/heads/`)) {
      const name = path.slice(`${API}/git/ref/heads/`.length);
      if (opts.refFailure && name === BRANCH) return json({ message: 'Forbidden' }, opts.refFailure);
      return heads[name]
        ? json({ object: { sha: heads[name] } })
        : json({ message: 'Not Found' }, 404);
    }
    if (method === 'GET' && path.startsWith(`${API}/git/commits/`)) {
      const sha = path.slice(`${API}/git/commits/`.length);
      return json({ sha, tree: { sha: `tree-of-${sha}` } });
    }
    if (method === 'POST' && path === `${API}/git/trees`) return json({ sha: NEW_TREE }, 201);
    if (method === 'POST' && path === `${API}/git/commits`) return json({ sha: NEW_COMMIT }, 201);
    if (method === 'POST' && path === `${API}/git/refs`) return json({}, 201);
    if (method === 'PATCH' && path === `${API}/git/refs/heads/${BRANCH}`) {
      return json({ message: 'ref update failed' }, opts.updateStatus ?? 200);
    }
    return json({ message: 'unexpected request' }, 422);
  };
}

const FILES = [
  { path: '.github/workflows/devdigest-review.yml', contents: 'name: DevDigest\n' },
  { path: '.devdigest/agents/sec.yaml', contents: 'name: Sec\n' },
  { path: '.devdigest/skills/sec--sql.md', contents: '# SQL\n' },
];

const commit = (startFrom?: 'branch' | 'base') =>
  client().commitFiles(REPO, {
    branch: BRANCH,
    base: 'main',
    message: 'Add DevDigest CI review',
    files: FILES,
    ...(startFrom ? { startFrom } : {}),
  });

const posts = (suffix: string) =>
  calls.filter((c) => c.method === 'POST' && c.path === `${API}/git/${suffix}`);
const patches = () => calls.filter((c) => c.method === 'PATCH');
const writes = () => calls.filter((c) => c.method !== 'GET');

describe('OctokitGitHubClient.commitFiles', () => {
  it('AC-021: a missing branch is created from the base head with every file in one commit', async () => {
    gitHubRepo({ branchExists: false });

    // The caller learns which branch was written.
    await expect(commit('branch')).resolves.toEqual({ branch: BRANCH });

    // One tree holds all the files, layered on the base tree so other files are kept.
    expect(posts('trees')).toHaveLength(1);
    expect(posts('trees')[0]!.body).toEqual({
      base_tree: `tree-of-${BASE_SHA}`,
      tree: FILES.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.contents })),
    });
    // Exactly one commit, on top of the base head.
    expect(posts('commits')).toHaveLength(1);
    expect(posts('commits')[0]!.body).toEqual({
      message: 'Add DevDigest CI review',
      tree: NEW_TREE,
      parents: [BASE_SHA],
    });
    // The new branch points at that commit; no existing ref is moved.
    expect(posts('refs')[0]!.body).toEqual({ ref: `refs/heads/${BRANCH}`, sha: NEW_COMMIT });
    expect(patches()).toHaveLength(0);
  });

  it.each([
    ['startFrom "branch"', 'branch' as const],
    ['no startFrom (the default)', undefined],
  ])('AC-023: an existing branch with %s gets the commit on its own head, without force', async (_l, startFrom) => {
    gitHubRepo({ branchExists: true });

    await commit(startFrom);

    // The parent is the branch head, so the commit is added to the open PR.
    expect(posts('commits').map((c) => c.body.parents)).toEqual([[BRANCH_SHA]]);
    // The tree is layered on what the branch already holds.
    expect(posts('trees')[0]!.body.base_tree).toBe(`tree-of-${BRANCH_SHA}`);
    // A plain fast-forward of devdigest/ci: history is never rewritten here.
    expect(patches().map((c) => c.body)).toEqual([{ sha: NEW_COMMIT, force: false }]);
    // The branch exists, so it is not created again.
    expect(posts('refs')).toHaveLength(0);
  });

  it('AC-024: an existing branch with startFrom "base" is rebuilt on the base head and force-moved', async () => {
    gitHubRepo({ branchExists: true });

    await commit('base');

    // The parent is the current head of the default branch, not the stale branch.
    expect(posts('commits').map((c) => c.body.parents)).toEqual([[BASE_SHA]]);
    // Nothing from the stale branch tree is carried over.
    expect(posts('trees')[0]!.body.base_tree).toBe(`tree-of-${BASE_SHA}`);
    // Not a fast-forward, so the ref of devdigest/ci is forced.
    expect(patches().map((c) => [c.path, c.body])).toEqual([
      [`${API}/git/refs/heads/${BRANCH}`, { sha: NEW_COMMIT, force: true }],
    ]);
  });

  it('AC-024: startFrom "base" without the branch creates it from the base head', async () => {
    gitHubRepo({ branchExists: false });

    await commit('base');

    // Same parent as any first export.
    expect(posts('commits').map((c) => c.body.parents)).toEqual([[BASE_SHA]]);
    // There is no ref to force.
    expect(posts('refs')).toHaveLength(1);
    expect(patches()).toHaveLength(0);
  });

  it('AC-021 / NFR-01: a 403 reading the branch ref is an error, not a missing branch, and hides the token', async () => {
    gitHubRepo({ branchExists: true, refFailure: 403 });

    const err = await rejection(commit('branch'));

    // GitHub's refusal reaches the caller with its status.
    expect(err).toMatchObject({ status: 403 });
    // Nothing is written on a guess that the branch is absent.
    expect(writes()).toHaveLength(0);
    // The error is safe to log or return.
    expect(errorText(err)).not.toContain(TOKEN);
  });

  it('AC-021: a failing ref update is not answered with a second commit', async () => {
    gitHubRepo({ branchExists: true, updateStatus: 502 });

    const err = await rejection(commit('branch'));

    // The failure is reported.
    expect(err).toMatchObject({ status: 502 });
    // A retry of the whole sequence would stack another commit on the branch.
    expect(posts('commits')).toHaveLength(1);
    // And the message stays free of the token.
    expect(errorText(err)).not.toContain(TOKEN);
  });
});

// ---- downloadArtifact -----------------------------------------------------

const MAX = 4096;

/** The API answers 302 to `location`; the blob host answers with `blob()`. */
function artifactHost(blob: () => Response, location: string | null = SIGNED_URL) {
  handler = ({ url }) =>
    url.host === 'api.github.com'
      ? new Response(null, { status: 302, headers: location === null ? {} : { location } })
      : blob();
}

const download = () => client().downloadArtifact(REPO, 77, { maxBytes: MAX });
const blobCalls = () => calls.filter((c) => c.url.host !== 'api.github.com');

describe('OctokitGitHubClient.downloadArtifact', () => {
  it('AC-060 / NFR-01: reads the zip from the redirect location without sending the token there', async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    artifactHost(() => new Response(bytes));

    const result = await download();

    // The artifact bytes arrive unchanged.
    expect(result).toEqual({ ok: true, bytes });
    // GitHub's API is asked with the configured token, and the redirect is not followed by fetch.
    expect(calls[0]!.path).toBe(`${API}/actions/artifacts/77/zip`);
    expect(calls[0]!.authorization).toContain(TOKEN);
    expect(calls[0]!.redirect).toBe('manual');
    // The other host is asked once, at the signed URL, with no Authorization header.
    expect(blobCalls().map((c) => [c.url.href, c.authorization])).toEqual([[SIGNED_URL, null]]);
  });

  it('NFR-03: a body of exactly the cap is accepted', async () => {
    artifactHost(() => new Response(new Uint8Array(MAX)));

    const result = await download();

    // The limit is "at most", so the boundary passes.
    expect(result.ok && result.bytes.byteLength).toBe(MAX);
  });

  it('NFR-03: a body over the cap is stopped while streaming, whatever size it declares', async () => {
    let chunks = 0;
    let cancelled = false;
    artifactHost(() => {
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            chunks += 1;
            controller.enqueue(new Uint8Array(1024));
            if (chunks === 1000) controller.close();
          },
          cancel() {
            cancelled = true;
          },
        },
        { highWaterMark: 0 },
      );
      return new Response(body, { headers: { 'content-length': '10' } });
    });

    // The declared 10 bytes are not believed.
    await expect(download()).resolves.toEqual({ ok: false, reason: 'too_large' });
    // Reading stops right after the cap (4 KB) and the rest of the 1 MB is never pulled.
    expect(cancelled).toBe(true);
    expect(chunks).toBeLessThan(10);
  });

  it.each([
    ['a plain http URL', 'http://blobs.example.test/a.zip?sig=SIGNED-SENTINEL'],
    ['a file URL', 'file:///etc/passwd?sig=SIGNED-SENTINEL'],
    ['a relative path', '/a.zip?sig=SIGNED-SENTINEL'],
    ['absent', null],
  ])('NFR-01: a redirect location that is %s is refused without fetching it', async (_l, location) => {
    artifactHost(() => new Response(new Uint8Array(1)), location);

    const err = await rejection(download());

    // Only GitHub's API was contacted.
    expect(blobCalls()).toHaveLength(0);
    // Neither the URL nor the token is in the error.
    expect(errorText(err)).not.toContain('SIGNED-SENTINEL');
    expect(errorText(err)).not.toContain(TOKEN);
  });

  it.each([404, 410])('EC-11: an artifact the API answers %i for is gone', async (status) => {
    handler = () => json({ message: 'Artifact has expired' }, status);

    // A deleted or expired artifact is a result, not a crash.
    await expect(download()).resolves.toEqual({ ok: false, reason: 'gone' });
  });

  it.each([404, 410])('EC-11: a signed URL that answers %i is gone too', async (status) => {
    artifactHost(() => new Response('gone', { status }));

    // The blob can expire between the redirect and the download.
    await expect(download()).resolves.toEqual({ ok: false, reason: 'gone' });
  });

  it('NFR-01: a refused signed URL is an error that carries neither the URL nor the token', async () => {
    artifactHost(() => new Response('AuthenticationFailed', { status: 403 }));

    const err = await rejection(download());

    // Not "gone": the artifact may still exist.
    expect(err).toMatchObject({ status: 403 });
    // The signature in the URL is a credential.
    expect(errorText(err)).not.toContain('SIGNED-SENTINEL');
    expect(errorText(err)).not.toContain('blobs.example.test');
    expect(errorText(err)).not.toContain(TOKEN);
  });
});

// ---- read methods ---------------------------------------------------------

describe('OctokitGitHubClient reads used by export and sync', () => {
  it('AC-022 / AC-023: findOpenPr asks for open PRs of this owner and branch only', async () => {
    handler = () => json([{ html_url: 'https://github.com/acme/web/pull/9' }]);

    // The existing setup PR is reused.
    await expect(client().findOpenPr(REPO, BRANCH)).resolves.toEqual({
      url: 'https://github.com/acme/web/pull/9',
    });
    // A closed PR or a fork's branch of the same name must not count.
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toMatchObject({
      state: 'open',
      head: 'acme:devdigest/ci',
    });

    handler = () => json([]);
    // No open PR: the export opens one.
    await expect(client().findOpenPr(REPO, BRANCH)).resolves.toBeNull();
  });

  it('AC-022: getDefaultBranch returns what GitHub reports now', async () => {
    handler = () => json({ default_branch: 'trunk' });

    // Not assumed to be "main".
    await expect(client().getDefaultBranch(REPO)).resolves.toBe('trunk');
  });

  it('AC-036 / AC-070: getFileText decodes the file at the given ref', async () => {
    const text = 'name: DevDigest — перевірка\n';
    handler = () =>
      json({ type: 'file', encoding: 'base64', content: Buffer.from(text).toString('base64') });

    // UTF-8 survives the base64 round trip.
    await expect(client().getFileText(REPO, '.devdigest/agents/sec.yaml', 'trunk')).resolves.toBe(text);
    // The requested ref is the one read.
    expect(calls[0]!.url.searchParams.get('ref')).toBe('trunk');
  });

  it('AC-036 / AC-070: getFileText is null only for a 404; other answers are errors', async () => {
    const read = () => client().getFileText(REPO, '.github/workflows/devdigest-review.yml', 'main');

    handler = () => json({ message: 'Not Found' }, 404);
    // Absent file.
    await expect(read()).resolves.toBeNull();

    handler = () => json({ message: 'Forbidden' }, 403);
    // "Cannot read" must not look like "not there".
    await expect(read()).rejects.toMatchObject({ status: 403 });

    handler = () => json([{ type: 'file', name: 'a' }]);
    // A directory carries no text, and is not absent either.
    await expect(read()).rejects.toThrow(/not a readable file/i);
  });

  it('AC-060 / AC-062: listWorkflowRuns returns the origin data of pull_request runs of one workflow', async () => {
    handler = () =>
      json({
        total_count: 1,
        workflow_runs: [
          {
            id: 501,
            run_attempt: 2,
            path: '.github/workflows/devdigest-review.yml@main',
            event: 'pull_request',
            status: 'completed',
            head_sha: BRANCH_SHA,
            head_branch: 'feature',
            head_repository: { full_name: 'mallory/web' },
            pull_requests: [{ number: 12 }],
            created_at: '2026-01-15T12:00:00Z',
          },
        ],
      });

    const runs = await client().listWorkflowRuns(REPO, 'devdigest-review.yml', { page: 2, perPage: 50 });

    // Every field the sync verifies is GitHub's own value.
    expect(runs).toEqual([
      {
        id: 501,
        attempt: 2,
        path: '.github/workflows/devdigest-review.yml@main',
        event: 'pull_request',
        status: 'completed',
        headSha: BRANCH_SHA,
        headBranch: 'feature',
        headRepo: 'mallory/web',
        pullNumbers: [12],
        createdAt: '2026-01-15T12:00:00Z',
      },
    ]);
    // Scoped to the workflow file, the pull_request event and the requested page.
    expect(calls[0]!.path).toBe(`${API}/actions/workflows/devdigest-review.yml/runs`);
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      event: 'pull_request',
      page: '2',
      per_page: '50',
    });
  });

  it('AC-060: a repository without the workflow has no runs, but a refusal is an error', async () => {
    const list = () => client().listWorkflowRuns(REPO, 'devdigest-review.yml', { page: 1, perPage: 50 });

    handler = () => json({ message: 'Not Found' }, 404);
    // Setup PR not merged yet.
    await expect(list()).resolves.toEqual([]);

    handler = () => json({ message: 'Forbidden' }, 403);
    // A token without Actions access is reported, not shown as "no runs".
    await expect(list()).rejects.toMatchObject({ status: 403 });
  });

  it('AC-060: listWorkflowJobs returns the jobs of all attempts across pages', async () => {
    const job = (id: number, attempt: number) => ({
      id,
      run_id: 501,
      run_attempt: attempt,
      name: 'DevDigest review (sec)',
      status: 'completed',
      conclusion: 'failure',
      started_at: '2026-01-15T12:00:00Z',
      completed_at: '2026-01-15T12:01:00Z',
      html_url: `https://github.com/acme/web/actions/runs/501/job/${id}`,
      steps: [{ name: 'Upload result', conclusion: 'success', number: 3 }],
    });
    handler = ({ url }) =>
      url.searchParams.get('page') === '2'
        ? json({ total_count: 2, jobs: [job(2, 2)] })
        : json({ total_count: 2, jobs: [job(1, 1)] }, 200, {
            link: `<https://api.github.com${API}/actions/runs/501/jobs?filter=all&per_page=100&page=2>; rel="next"`,
          });

    const jobs = await client().listWorkflowJobs(REPO, 501);

    // Earlier attempts are asked for, and nothing past the first page is lost.
    expect(calls[0]!.url.searchParams.get('filter')).toBe('all');
    expect(jobs.map((j) => [j.id, j.attempt])).toEqual([
      [1, 1],
      [2, 2],
    ]);
    // The fields a run row is built from.
    expect(jobs[0]).toMatchObject({
      runId: 501,
      name: 'DevDigest review (sec)',
      conclusion: 'failure',
      htmlUrl: 'https://github.com/acme/web/actions/runs/501/job/1',
      steps: [{ name: 'Upload result', conclusion: 'success' }],
    });
  });

  it('AC-060 / EC-11: listRunArtifacts reports the declared size and expiry', async () => {
    handler = () =>
      json({
        total_count: 1,
        artifacts: [{ id: 77, name: 'devdigest-result-sec', size_in_bytes: 900, expired: true }],
      });

    // The sync decides on these without downloading.
    await expect(client().listRunArtifacts(REPO, 501)).resolves.toEqual([
      { id: 77, name: 'devdigest-result-sec', sizeBytes: 900, expired: true },
    ]);
  });

  it('AC-062: listPullsForBranch drops PRs whose head is another or a deleted repository', async () => {
    const pr = (number: number, fullName: string | null) => ({
      number,
      head: { sha: BRANCH_SHA, repo: fullName === null ? null : { full_name: fullName } },
    });
    handler = () => json([pr(1, 'Acme/Web'), pr(2, 'mallory/web'), pr(3, null)]);

    // Only same-repository PRs can vouch for a run; names compare case-insensitively.
    await expect(client().listPullsForBranch(REPO, 'feature')).resolves.toEqual([
      { number: 1, head_sha: BRANCH_SHA },
    ]);
    // Closed and merged PRs are included.
    expect(calls[0]!.url.searchParams.get('state')).toBe('all');
  });
});
