<!-- planner-spec -->
# Spec: DevDigest MCP server (`mcp/`, `@devdigest/mcp`)

## Goal
Add a local stdio MCP server that lets Claude Code drive DevDigest: list the configured reviewer agents, run one on an imported PR and wait for the result, read the grounded verdict and findings, and read a repo's conventions. A user can ask "Review PR #3 in repo X with the Security Reviewer and tell me if there are critical findings", and the answer is grounded in real DevDigest findings instead of the model's own guesses.

## Non-goals
- No `list_prs` / `list_repos` tools. `gh` and the GitHub MCP already cover them. Repo and PR lookup happens only inside other tools.
- No server changes. The API is consumed as it is today.
- No real blast-radius computation. `get_blast_radius` is an honest stub with a defined interface, and the real tool is homework. It will need a new server route, which this spec does not design. *(Superseded 2026-12-01: implemented by `specs/blast-radius.md` — route `GET /pulls/:id/blast`, real handler; see `mcp/docs/tools.md`.)*
- No finding actions (accept/dismiss), run deletion, agent CRUD, repo import, PR sync trigger or convention scan.
- No HTTP/SSE MCP transport, and no auth. The API is loopback-only.
- No `@devdigest/shared` alias (see Design → Contract changes).

## Context
All facts below were `verified` by reading them in this run, unless they are marked otherwise.

**Existing scaffold (untracked, keep):**
- `mcp/package.json:9-12`: scripts `"start": "tsx src/index.ts"`, `"inspect": "npx -y @modelcontextprotocol/inspector tsx src/index.ts"`, `"typecheck": "tsc --noEmit -p tsconfig.json"`, `"test": "vitest run"`. Deps `:14-23`: `@modelcontextprotocol/sdk ^1.32.2`, `zod ^3.25.76`, dev `tsx`, `typescript ^5.9.3`, `vitest ^2.1.9`, `@types/node ^22`. `package-lock.json` exists, so this is an npm package.
- `mcp/src/index.ts:6-8`: `new DevDigestApi(resolveApiUrl(process.env.DEVDIGEST_API_URL))`, then `createServer(api).connect(new StdioServerTransport())`, and logs go to stderr only (`:5` "stdout is the MCP channel").
- `mcp/src/server.ts:6-9`: `INSTRUCTIONS` is already written ("…use these tools to run a DevDigest reviewer agent on a PR, read its grounded findings and verdict, or get a repo's accepted coding conventions. Report what DevDigest returned…"). `:11-15`: `createServer(api, opts?: ToolOptions)` → `registerTools(server, api, opts)` from `./tools.js`.
- `mcp/src/api.ts`, `mcp/src/tools.ts`, `mcp/tsconfig.json` and the tests do not exist yet. A glob of `mcp/{*,src/*,test/*}` returned only `package.json`, `package-lock.json`, `src/server.ts` and `src/index.ts`.

**API routes the server consumes (server at `http://127.0.0.1:13001`, see `README.md:14`):**
- `GET /agents` returns `Agent[]`. `server/src/vendor/shared/contracts/knowledge.ts:341-358` has `id, name, description, provider, model, system_prompt, …, enabled, version, strategy, ci_fail_on, repo_intel, skill_count`. The seeded names are `General Reviewer`, `Security Reviewer`, `Performance Reviewer` and `API Contract Reviewer` (`server/src/db/seed.ts:270,281,292,303`).
- `POST /pulls/:id/review` takes the body `RunRequest` `{agentId?: string, all?: boolean}` (`contracts/platform.ts:270-273`). It is rate limited to `max: 10, timeWindow: '1 minute'` (`server/src/modules/reviews/routes.ts:29`) and returns `{ pr_id, runs, reviews }` (`:43`). Runs are fire-and-forget (`server/src/modules/reviews/service.ts:131-137`, "Fire-and-forget: the HTTP response returns now with the runIds"). A missing pull returns `NotFoundError('Pull request not found')` (`:109-110`).
- **The server does not reject a disabled agent when `agentId` is given.** `resolveTargets` (`service.ts:50-54`) only filters `enabled` for `all`, and for `agentId` it does `getById` and returns `[agent]`. So the MCP must enforce "enabled" itself.
- `GET /pulls/:id/runs` returns `RunSummary[]` (`contracts/trace.ts:106-126`; `status: z.string().nullable(), // running | done | failed | cancelled` at `:112`, plus `error`, `duration_ms`, `findings_count`, `score`, `blockers`), newest first (`server/src/modules/reviews/repository/run.repo.ts:57` `orderBy(desc(t.agentRuns.ranAt))`).
- `POST /runs/:id/cancel` returns `{ ok: true }` (`reviews/routes.ts:114-118`). `cancelRunIfRunning` only updates rows with `status = 'running'` (`run.repo.ts:101-108`).
- Reaped runs: on boot, `reapStaleRunningRuns` sets `status: 'failed'` and does not touch `error` (`run.repo.ts:112-119`), so a run interrupted by an API restart reads `failed` with `error = null` (`inferred` from the `.set({ status: 'failed' })` call). This only happens on boot (`server/CLAUDE.md:36`).
- `GET /pulls/:id/reviews` returns `ReviewDto[]` (`server/src/modules/reviews/helpers.ts:19-33`: `id, pr_id, agent_id, run_id, agent_name?, kind: 'summary'|'review', verdict, summary, score, model, grounding?, created_at, findings`), newest first (`repository/review.repo.ts:66`). Findings come from `findingRowToDto` (`helpers.ts:35-54`): `severity, category, title, file, start_line, end_line, rationale, suggestion, confidence, kind, evidence: null, review_id, accepted_at, dismissed_at`. Severity is `CRITICAL|WARNING|SUGGESTION` (`contracts/findings.ts:11`) and verdict is `request_changes|approve|comment` (`:34`).
- The seeded review has `agent_id = null`, so a per-agent selection needs a null bucket (`server/INSIGHTS.md:15`).
- `GET /repos` returns `Repo[]` (`contracts/platform.ts:143-153`: `id, owner, name, full_name, …`). The route is at `server/src/modules/repos/routes.ts:33-36`.
- `GET /repos/:id/pulls` returns `PrMeta[]`, where `id: z.string().nullish()` and `number` (`contracts/platform.ts:160-162`). **This route has a side effect.** When a GitHub token is configured it upserts PRs from GitHub (`server/src/modules/pulls/routes.ts:41-78`) and backfills up to `BACKFILL_LIMIT = 10` detail fetches (`:89`). It returns 404 `Repo not found` (`:32`).
- `GET /repos/:repoId/conventions` returns `ConventionsResponse { scan, items, stats }` (`contracts/knowledge.ts:284-288`). Items are `ConventionCandidate` (`:238-252`: `id, rule, evidence_path, evidence_snippet, evidence_lines {start,end} | null, evidence_url, confidence, status, skill_id, created_at`), with status `pending|accepted|rejected` (`:234`). It returns 404 when the repo is missing (`server/src/modules/conventions/service.ts:76-77,186`).
- Blast radius has no HTTP route. It exists only in-process as `getBlastRadius(repoId, changedFiles): Promise<BlastResult>` (`server/src/modules/repo-intel/types.ts:147`, result `:74-86`). The shared zod shape is `BlastRadius { changed_symbols: ChangedSymbol[], downstream: DownstreamImpact[], summary }` (`contracts/brief.ts:105-132`).
- Error envelope: `{ error: { code, message, details } }` for `AppError` (`server/src/app.ts:167-171`), and 422 `validation_error` for zod (`:132-165`). Other errors fall through to `reply.status(e.statusCode ?? 500)` with `code: 'internal_error'` (`:174-177`). A 429 from `@fastify/rate-limit` probably takes this path, so the status is 429 but the body code is `internal_error` (`inferred`; the plugin's error shape was not read). **Map 429 by HTTP status, not by body.** The global limit is 120/min outside tests (`app.ts:109-111`).
- Host/origin guard: "Non-browser clients (curl, the MCP server, the pre-push CLI) send no Origin and pass" (`server/src/platform/local-only.ts:13-14`).

**Patterns to copy:**
- npm package CI: `.github/workflows/reviewer-core.yml:9-49` (path filter, `actions/setup-node@v4` with `cache: npm`, `npm ci`, `npm run typecheck`, `npm test`).
- tsconfig: `reviewer-core/tsconfig.json:1-29` (ES2022, `moduleResolution: Bundler`, `strict`, `noUncheckedIndexedAccess`, `noEmit`, `types: ["node"]`).
- vitest config: `reviewer-core/vitest.config.ts:12-16` (`environment: 'node'`, `include: ['test/**/*.test.ts', …]`).
- Suite map table: `TESTING.md:25-33`. Path-filter convention: `TESTING.md:91-93`. Package table: `README.md:12-19`. Roadmap lists "M4 | `devdigest-mcp` server · Blast Radius" (`README.md:86`).
- npm `--prefix … exec` keeps the caller's cwd (`INSIGHTS.md:26`). This matters for the `.mcp.json` command.

**SDK facts (`@modelcontextprotocol/sdk` 1.32.2):** these were reported by the caller as verified in `mcp/node_modules`. They were **not re-read in this run** and Context7 was not queried, so treat them as `inferred` until T-002's typecheck confirms them:
- `server.registerTool(name, { title, description, inputSchema, outputSchema, annotations }, handler)` accepts zod v3 raw shapes.
- With `outputSchema`, a non-error result must carry `structuredContent`, which is validated. Validation is skipped when `isError: true`.
- A thrown handler error becomes an `isError` text result.
- The handler's `extra` has `signal`, `_meta.progressToken` and `sendNotification`.
- `InMemoryTransport.createLinkedPair()` and `Client` work for tests. The default `Client` request timeout is 60 s.
- Claude Code cuts instructions at 4096 chars and allows long tool calls.

## Requirements
This is a one-module task. The `mcp/` package is a Node backend package, so everything is under **Backend**.

### Backend
- **FR-001** When started with `npm start` in `mcp/`, the server shall speak MCP over stdio and write nothing to stdout except MCP messages. All logs go to stderr.
- **FR-002** When a client initializes, the server shall return the `INSTRUCTIONS` string from `mcp/src/server.ts:6-9`, which is at most 3 sentences and at most 4096 chars.
- **FR-003** When a client calls `tools/list`, the server shall list exactly five tools: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius`.
- **FR-004** The server must not register a `list_prs` or `list_repos` tool.
- **FR-005** Each tool shall declare a `title`, a `description` whose first sentence says when to call it, a zod `inputSchema` with a `.describe()` on every field, and an `outputSchema`.
- **FR-006** `list_agents`, `get_findings`, `get_conventions` and `get_blast_radius` shall declare `annotations { readOnlyHint: true, openWorldHint: false }`.
- **FR-007** `run_agent_on_pr` shall declare `annotations { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }`.
- **FR-008** `list_agents` shall return `{ agents: [{ id, name, description, enabled, model }] }`. `system_prompt` and every other `Agent` field must not appear.
- **FR-009** Given `repo` as `owner/name` and `pr_number`, the tools shall resolve the PR uuid in four steps: `GET /repos`, then a case-insensitive `full_name` match, then `GET /repos/:id/pulls`, then a `number` match with a non-null `id`.
- **FR-010** `run_agent_on_pr` shall accept `agent` as an agent id, or as an agent name matched case-insensitively after trimming.
- **FR-011** When `agent` matches no agent, `run_agent_on_pr` shall return `isError` listing every valid agent name, and shall send no POST.
- **FR-012** When the matched agent has `enabled: false`, `run_agent_on_pr` must not start a run. It shall return `isError` that names the agent and lists the enabled agents.
- **FR-013** `run_agent_on_pr` shall start exactly one run per call by sending `POST /pulls/:id/review` with body `{ agentId }`. It must never send `all: true`.
- **FR-014** After starting the run, `run_agent_on_pr` shall poll `GET /pulls/:id/runs` every `pollIntervalMs` (default 2500) until the started `run_id` has status `done`, `failed` or `cancelled`. `null` and `running` mean "keep polling".
- **FR-015** While polling, when the request carries a `progressToken`, `run_agent_on_pr` shall send a `notifications/progress` after each poll, with a message that names the agent and the elapsed seconds.
- **FR-016** When the client cancels the tool call (`extra.signal` aborts), `run_agent_on_pr` shall send `POST /runs/:run_id/cancel` once for the run it started, and then stop polling.
- **FR-017** When the run is still non-terminal after `runTimeoutMs` (default 600000, env `DEVDIGEST_RUN_TIMEOUT_MS`), `run_agent_on_pr` shall stop polling. It shall return `isError` that includes the `run_id` and tells the model to call `get_findings` with that `run_id` later. The run must not be cancelled.
- **FR-018** When the run ends `done`, `run_agent_on_pr` shall return `{ run_id, agent_name, status: 'done', verdict, score, counts: { critical, warning, suggestion }, findings_count, duration_ms }`. Counts and `findings_count` come from the review whose `run_id` matches and exclude findings with `dismissed_at` set.
- **FR-019** When the run ends `failed` or `cancelled`, `run_agent_on_pr` shall return `isError` with the run's `error`. When `error` is `null`, the text shall say that the run was interrupted (most likely an API restart) and suggest retrying.
- **FR-020** `get_findings` without `run_id` shall return the newest `kind: 'review'` review per agent, with `agent_id = null` as its own bucket, as `{ reviews: [{ run_id, agent_name, verdict, summary, score, findings }] }`.
- **FR-021** In `get_findings` output, every finding shall have exactly `{ severity, title, file, lines, rationale }`, where `lines` is `"start-end"` (or `"start"` when equal). Findings are sorted CRITICAL, then WARNING, then SUGGESTION, and `rationale` is capped at 600 chars with an ellipsis.
- **FR-022** `get_findings` must not return findings that have `dismissed_at` set.
- **FR-023** When `get_findings` gets a `run_id` with no review row, it shall look the run up in `GET /pulls/:id/runs`. It returns `isError` "still running, retry shortly" for `running`, the run's error text for `failed`/`cancelled`, and "no such run on this PR" when the run is absent.
- **FR-024** `get_conventions` shall return `{ conventions: [{ rule, evidence_path, evidence_lines }] }` filtered by `status` (`accepted` by default, or one of `pending|rejected|all`). `evidence_lines` is `"start-end"` or `null`.
- **FR-025** When `get_conventions` finds no matching items, it shall return an empty list, and its text content shall suggest running a conventions scan in the DevDigest UI.
- **FR-026** `get_blast_radius` shall declare the input `{ repo, pr_number }` and the output schema defined in Design. It shall always return `isError` "not implemented yet" and make no API call. *(Superseded 2026-12-01: implemented by `specs/blast-radius.md` — route `GET /pulls/:id/blast`, real handler; see `mcp/docs/tools.md`.)*
- **FR-027** When the API is unreachable (fetch rejects, or a per-request timeout), any tool shall return `isError` that names the API URL and says to start the stack with `./scripts/dev.sh`.
- **FR-028** When `repo` is not among the imported repos, the tools shall return `isError` that says to import the repo in DevDigest, and that lists up to 10 imported `full_name`s.
- **FR-029** When the PR number is missing from the repo's pulls, or its `id` is null, the tools shall return `isError` that says to open the repo in DevDigest so its PRs sync (a GitHub token is needed).
- **FR-030** When the API answers HTTP 429, the tools shall return `isError` that says DevDigest's rate limit was hit (10 review starts per minute) and to wait about a minute before retrying.
- **FR-031** When an API response fails the local zod schema, or the API returns another non-2xx status, the tools shall return `isError` with the route, the status and the envelope `error.message`, and must not dump the raw body.
- **FR-032** Every successful result shall carry `structuredContent` that matches the `outputSchema`, plus one text content block with the same object as JSON.
- **FR-033** The server must call only these API routes: `GET /agents`, `GET /repos`, `GET /repos/:id/pulls`, `POST /pulls/:id/review`, `GET /pulls/:id/runs`, `POST /runs/:id/cancel`, `GET /pulls/:id/reviews`, `GET /repos/:id/conventions`.
- **FR-034** `resolveApiUrl` shall default to `http://127.0.0.1:13001`. When `DEVDIGEST_API_URL` is not a valid http(s) URL, or its hostname is not `127.0.0.1`, `localhost` or `::1`, the process shall print the reason to stderr and exit with code 1.
- **FR-035** The server shall start without the DevDigest API running. Reachability is checked per tool call, not at boot.
- **FR-036** The package shall import nothing from `server/`, `client/` or `reviewer-core/`, so it runs without `scripts/dev.sh` or `scripts/e2e.sh` starting it.

## Success criteria
- **SC-001** `npm run typecheck` in `mcp/` exits 0.
- **SC-002** `npm test` in `mcp/` exits 0, and the test files `api`, `poll`, `tools` and `acceptance` all report passing tests.
- **SC-003** `npx @modelcontextprotocol/inspector --cli tsx src/index.ts --method tools/list` (run in `mcp/`) prints exactly 5 tool names, and none of them is `list_prs` or `list_repos`.
- **SC-004** With `./scripts/dev.sh` running and the DB seeded, `… --cli tsx src/index.ts --method tools/call --tool-name list_agents` returns 4 agents, and no `system_prompt` key appears in the output.
- **SC-005** With the API stopped, the same `list_agents` call returns `isError: true`, and the text contains `./scripts/dev.sh`.
- **SC-006** `test/acceptance.test.ts` asserts the fake-API call log in order (`GET /agents`, `GET /repos`, `GET /repos/:id/pulls`, `POST /pulls/:id/review`, at least one `GET /pulls/:id/runs`, `GET /pulls/:id/reviews`). It also asserts that `get_findings` reports the same CRITICAL count as the fake review, excluding the dismissed one.
- **SC-007** After `claude mcp add …` (T-013), `claude mcp list` shows `devdigest` as connected, and `.mcp.json` exists at the repo root with a `devdigest` entry.
- **SC-008** In Claude Code, the acceptance prompt on a seeded or imported PR produces tool calls `list_agents` → `run_agent_on_pr` → `get_findings`. The answer's critical-finding titles match the DevDigest UI for that run.
- **SC-009** `.github/workflows/mcp.yml` exists, its `paths:` include `mcp/**`, and its jobs run `npm ci`, `npm run typecheck` and `npm test` in `mcp/`.

## Constraints
- **npm package** (lockfile `mcp/package-lock.json`). Change dependencies only with `npm install <pkg>` in `mcp/`. Never edit the lockfile by hand (root `CLAUDE.md` → Protected files). No new dependency is planned.
- **TypeScript 5.9, strict, ESM, `moduleResolution: Bundler`, Node ≥ 22** (root `CLAUDE.md` → Shared stack). Relative imports carry `.js` (`mcp/src/server.ts:3`).
- **No server changes.** The disabled-agent guard and the route allow-list live in MCP domain code, because the server would run a disabled agent (`service.ts:50-54`).
- **stdout is reserved** for MCP frames (`mcp/src/index.ts:5`). No `console.log` anywhere in `mcp/src`.
- **Loopback only.** The API has no auth (root `CLAUDE.md` → Gotchas), so the client only talks to loopback hosts (FR-034).
- **CI path filters** (`TESTING.md:91-93`): the new workflow filters on `mcp/**` and its own file. There is no cross-package alias, so no other path is needed.
- **Naming:** kebab-case files (root `CLAUDE.md` → Naming). Tests are `mcp/test/<source-file>.test.ts`, following the `reviewer-core/test/` rule.
- `server/clones/` is never read.

## Assumptions
- **A-1** The default overall run cap is 10 min (`DEVDIGEST_RUN_TIMEOUT_MS`) and the poll interval is 2.5 s. The brief said "2–3 s" and "configurable cap". Only the cap is read from env, and the interval is a `ToolOptions` field for tests.
- **A-2** On timeout the run is left running, not cancelled. Its LLM cost is already being spent, and `get_findings` with `run_id` can pick it up later.
- **A-3** Agent matching is an exact case-insensitive name or an exact id. There is no fuzzy match, because the model is expected to call `list_agents` first and copy a name.
- **A-4** Local narrow zod schemas are used instead of importing `@devdigest/shared` (reasons in Design).
- **A-5** `get_findings` returns a `reviews` array even when `run_id` is given (then it has one item). This keeps one output schema.
- **A-6** The `.mcp.json` command is `mcp/node_modules/.bin/tsx mcp/src/index.ts`, not the brief's `npx tsx mcp/src/index.ts`. The repo root has no `node_modules`, so `npx tsx` would download a fresh tsx (`inferred`). This also assumes Claude Code launches project-scope servers with the project root as cwd.
- **A-7** Each HTTP request has a 30 s timeout (`AbortSignal.timeout`), combined with the tool's `extra.signal` through `AbortSignal.any`. 30 s rather than less, because `GET /repos/:id/pulls` may run a GitHub sync plus up to 10 detail fetches (`pulls/routes.ts:41-89`).
- **A-8** Read tools keep `readOnlyHint: true` even though `GET /repos/:id/pulls` upserts PR rows from GitHub. From the user's view this is an idempotent cache refresh, not a mutation (see Risks).

## Edge cases
- **Disabled agent requested** → FR-012 (server would run it).
- **Unknown agent / typo** → FR-011.
- **Repo given as URL or without owner** → the input schema regex `^[\w.-]+\/[\w.-]+$` rejects it at validation. The SDK returns an input error before the handler runs (FR-005).
- **PR present on GitHub but not synced** → FR-029.
- **`PrMeta.id` null** (`platform.ts:161` nullish) → FR-029.
- **Run reaped after an API restart while polling** (`failed`, `error = null`) → FR-019.
- **API goes down mid-poll** → the poll's fetch rejects. This is FR-027, and the text also includes the `run_id`.
- **Run disappears from the list** (deleted in UI) → `isError` "run <id> no longer exists" (new; covered by the FR-014 poll test).
- **`done` but no review row with that `run_id` yet** → re-fetch reviews up to 3 times, 1 s apart. If it is still missing, return `status: 'done'` with `verdict: null`, `score: null`, zero counts and `findings_count` from the run row (new, FR-018).
- **Client cancel** → FR-016. A cancel that races with completion is harmless, because `cancelRunIfRunning` only updates `running` rows (`run.repo.ts:101-108`).
- **Two concurrent `run_agent_on_pr` calls on the same PR** → each tracks only its own `run_id` (FR-013/FR-014).
- **429 on POST review** (10/min) → FR-030.
- **Seeded review with `agent_id = null`** → its own bucket with `agent_name: null` (FR-020).
- **`kind: 'summary'` reviews** → excluded (FR-020).
- **No reviews yet on the PR** → `get_findings` returns `isError` "no DevDigest review for this PR yet; call run_agent_on_pr" (new, FR-020).
- **Conventions never scanned / empty filter result** → FR-025.
- **Malformed `DEVDIGEST_API_URL` or a remote host** → FR-034.

## Open questions
- [NEEDS CLARIFICATION: The SDK 1.32.2 facts in Context (registerTool signature, `extra.signal`/`_meta.progressToken`/`sendNotification`, structuredContent validation, `InMemoryTransport`) were not re-read in this run. T-002/T-007 typecheck is the gate. If a name differs, adapt tools.ts. The FRs do not change.]
- [NEEDS CLARIFICATION: The MCP Inspector UI has a default request timeout (the SDK Client default is 60 s), so `run_agent_on_pr` may time out in the Inspector UI before the review ends. Raise the timeout in the Inspector's configuration panel (setting name not verified), or verify `run_agent_on_pr` only through the CLI and Claude Code.]
- [NEEDS CLARIFICATION: The exact JSON body of a 429 from `@fastify/rate-limit` is unverified. The plan maps on HTTP status only, so the plan does not depend on the answer.]
- [NEEDS CLARIFICATION: Does Claude Code start project-scope stdio servers with cwd = project root? If not, `.mcp.json` must use absolute paths, or `npm --prefix mcp exec -- tsx mcp/src/index.ts` (cwd stays the caller's per `INSIGHTS.md:26`). Check during T-013.]
- [NEEDS CLARIFICATION: For the homework, `get_blast_radius` will need a new server route that wraps `repoIntel.getBlastRadius(repoId, changedFiles)` (`repo-intel/types.ts:147`), for example `GET /pulls/:id/blast-radius` returning shared `BlastRadius` (`contracts/brief.ts:127-131`). Route name and shape are deferred to that task.] → Resolved: `GET /pulls/:id/blast` (`specs/blast-radius.md`).

## Design
### Shared
- **Contract changes:** none in `server/src/vendor/shared`, so there is no client mirror to update and no effect on `reviewer-core`. **Decision: keep local narrow zod schemas in `mcp/src/api.ts`, and do not alias `@devdigest/shared`.** Reasons:
  1. The main read shape, `ReviewDto`, is not in shared. It is a server-local interface (`server/src/modules/reviews/helpers.ts:19-33`), so an alias would not cover it anyway.
  2. Narrow schemas parse only the fields the tools emit. Zod `z.object` strips unknown keys by default, so unrelated server additions do not break the MCP.
  3. An alias would need the zod path trick that `reviewer-core/tsconfig.json:21-26` uses, a vitest alias (`reviewer-core/vitest.config.ts:5-10`), a `server/src/vendor/shared/**` CI path filter, and a full checkout to typecheck. That is coupling a standalone tool does not need.
  4. Cost: drift is caught at runtime (FR-031), not at compile time. This is listed under Risks.
- **API consumed:** the eight routes in FR-033, with request and response shapes as listed in Context. HTTP status mapping:

  | Status / condition | Meaning | FR |
  |---|---|---|
  | fetch rejects or times out | unreachable | FR-027 |
  | 404 | `not_found` (repo or pull) | FR-028, FR-029 |
  | 429 | rate limit | FR-030 |
  | other non-2xx | envelope message | FR-031 |
  | schema mismatch | unexpected response | FR-031 |

- **MCP tool contract** (zod raw shapes; all fields carry `.describe()`):
  - `list_agents`. Input: `{}`. Output: `{ agents: z.array({ id: string, name: string, description: string, enabled: boolean, model: string }) }`.
  - `run_agent_on_pr`. Input: `{ repo: string /^[\w.-]+\/[\w.-]+$/ "owner/name as imported in DevDigest", pr_number: int positive, agent: string min 1 "agent name from list_agents, or its id" }`. Output: `{ run_id: string, agent_name: string, status: z.literal('done'), verdict: enum(request_changes|approve|comment).nullable(), score: int.nullable(), counts: { critical: int, warning: int, suggestion: int }, findings_count: int, duration_ms: int.nullable() }`.
  - `get_findings`. Input: `{ repo, pr_number, run_id?: string "a run_id returned by run_agent_on_pr; omit for the latest review of every agent" }`. Output: `{ reviews: z.array({ run_id: string.nullable(), agent_name: string.nullable(), verdict: enum.nullable(), summary: string.nullable(), score: int.nullable(), findings: z.array({ severity: enum(CRITICAL|WARNING|SUGGESTION), title: string, file: string, lines: string, rationale: string }) }) }`.
  - `get_conventions`. Input: `{ repo, status?: enum(accepted|pending|rejected|all).default('accepted') }`. Output: `{ conventions: z.array({ rule: string, evidence_path: string, evidence_lines: string.nullable() }) }`.
  - `get_blast_radius` (homework interface). Input: `{ repo, pr_number }`. Output: `{ changed_symbols: z.array({ name: string, file: string, kind: string }), downstream: z.array({ symbol: string, callers: z.array({ name: string, file: string, line: int }), endpoints_affected: z.array(string), crons_affected: z.array(string) }), summary: string, degraded: boolean }`. This mirrors shared `BlastRadius` (`contracts/brief.ts:105-132`) plus `degraded` from `BlastResult` (`repo-intel/types.ts:85`). The stub returns `isError` text: "get_blast_radius is not implemented yet in DevDigest (planned). Use get_findings for this PR instead; don't retry."
  - Descriptions, one sentence on WHEN to call plus one on what it returns:
    - `list_agents`: "Call first when the user names a DevDigest reviewer agent or asks which reviewers exist, to get exact agent names for run_agent_on_pr."
    - `run_agent_on_pr`: "Call when the user asks DevDigest to review a PR with a specific agent; it starts the run and waits (1–5 min) until it finishes."
    - `get_findings`: "Call after run_agent_on_pr, or when the user asks what DevDigest found on a PR, to get the verdict and non-dismissed findings."
    - `get_conventions`: "Call when you need this repo's house rules as extracted by DevDigest (for review or code changes)."
    - `get_blast_radius`: "Call to see which callers and endpoints a PR's changes reach — not implemented yet, returns an error."
- **Data model:** none.
- **Integration:** a single package. The order is api → errors/resolve/poll → tools → tests. There is no parallel frontend side.

### Backend
- **Affected files:**
  - `mcp/tsconfig.json`: **create**. A copy of `reviewer-core/tsconfig.json:1-28` without `paths`, with `"include": ["src/**/*.ts", "test/**/*.ts"]`.
  - `mcp/vitest.config.ts`: **create**. `test: { environment: 'node', include: ['test/**/*.test.ts'] }` (pattern `reviewer-core/vitest.config.ts:12-16`).
  - `mcp/src/api.ts`: **create**. Exports:
    - `DevDigestApi` with `constructor(baseUrl: string, fetchImpl: typeof fetch = fetch)` and `readonly baseUrl`.
    - Methods `listAgents()`, `listRepos()`, `listPulls(repoId)`, `startReview(pullId, agentId)`, `listRuns(pullId)`, `cancelRun(runId)`, `listReviews(pullId)` and `listConventions(repoId)`. Each takes `signal?: AbortSignal`.
    - Local zod response schemas, plus `DevDigestApiError { kind: 'unreachable'|'http'|'bad_response', status?, code?, route, message }` and `resolveApiUrl(raw?: string): string` (FR-034).
    - A private `request` helper that checks each route against the allow-list (FR-033).
  - `mcp/src/errors.ts`: **create**. Holds `ToolFailure extends Error` (a domain error with user-facing text), `toolError(text)` → `{ isError: true, content: [{type:'text', text}] }`, `toolOk(obj)` → `{ structuredContent: obj, content: [{type:'text', text: JSON.stringify(obj)}] }` (FR-032), and `mapError(err, apiUrl)`, which turns a `DevDigestApiError` or `ToolFailure` into actionable text (FR-027 to FR-031).
  - `mcp/src/resolve.ts`: **create**. `resolvePull(api, repo, prNumber, signal)` → `{ repoId, pullId, fullName }` (FR-009, FR-028, FR-029). `resolveAgent(agents, input)` → the agent, or throws `ToolFailure` (FR-010 to FR-012).
  - `mcp/src/poll.ts`: **create**. `waitForRun({ api, pullId, runId, intervalMs, timeoutMs, signal, sleep, now, onTick })` → `{ kind: 'terminal', run } | { kind: 'timeout' } | { kind: 'aborted' } | { kind: 'missing' }`. `sleep(ms, signal)` and `now()` are injectable (FR-014 to FR-017).
  - `mcp/src/tool-schemas.ts`: **create**. Input/output zod shapes for all 5 tools, including the blast-radius homework interface (FR-005, FR-026).
  - `mcp/src/tools.ts`: **create**. Exports `ToolOptions { pollIntervalMs?: number; runTimeoutMs?: number; sleep?; now? }` and `registerTools(server, api, opts = {})`, which registers the 5 tools with descriptions and annotations. Handlers wrap their body in `try { … } catch (e) { return toolError(mapError(e, api.baseUrl)) }`. The helpers `summarizeFindings`, `severityCounts`, `formatLines` and `latestPerAgent` are exported for tests.
  - `mcp/src/index.ts`: **modify**. Wrap `resolveApiUrl` in try/catch → `console.error` + `process.exit(1)` (FR-034), and pass `{ runTimeoutMs: Number(process.env.DEVDIGEST_RUN_TIMEOUT_MS) || undefined }` to `createServer` (FR-017).
  - `mcp/src/server.ts`: **keep** (no change expected). Edit `INSTRUCTIONS` only if the FR-002 test fails.
  - `mcp/test/helpers/fake-api.ts`: **create**. An in-memory fake `fetch` with a route table and seeded state (agents incl. one disabled, a repo, pulls incl. an `id: null` one, runs that progress `running`→`done` after N polls, reviews incl. a dismissed CRITICAL and a null-agent review, conventions), plus a `calls` log and fault switches (`unreachable`, `status429`, `badShape`).
  - `mcp/test/api.test.ts`, `mcp/test/poll.test.ts`, `mcp/test/tools.test.ts`, `mcp/test/acceptance.test.ts`: **create** (see Test plan).
  - `.github/workflows/mcp.yml`: **create** (pattern `.github/workflows/reviewer-core.yml`).
  - `mcp/CLAUDE.md`, `mcp/INSIGHTS.md`, `mcp/docs/tools.md`: **create**. Module docs as listed in the root `CLAUDE.md` Map convention ("Each module has its own `CLAUDE.md`, plus `docs/`, `specs/` and `INSIGHTS.md`").
  - `CLAUDE.md` (root), `TESTING.md`, `README.md`: **modify** (rows for the new package).
  - `.mcp.json` (root): **create**, through `claude mcp add`.
- **Flow (`run_agent_on_pr`):**

```mermaid
sequenceDiagram
  participant CC as Claude Code
  participant T as tools.ts
  participant API as DevDigest API
  CC->>T: run_agent_on_pr(repo, pr_number, agent)
  T->>API: GET /agents
  Note over T: resolveAgent (unknown / disabled → isError, no POST)
  T->>API: GET /repos, GET /repos/:id/pulls
  Note over T: resolvePull (not imported / not synced → isError)
  T->>API: POST /pulls/:pullId/review {agentId}
  API-->>T: {runs:[{run_id}]}
  loop every pollIntervalMs until terminal / timeout / abort
    T->>API: GET /pulls/:pullId/runs
    T-->>CC: notifications/progress (if progressToken)
  end
  alt aborted
    T->>API: POST /runs/:run_id/cancel
  else done
    T->>API: GET /pulls/:pullId/reviews
    T-->>CC: structuredContent {run_id, verdict, score, counts…}
  else failed / cancelled / timeout
    T-->>CC: isError with next step
  end
```

### Frontend
None.

## Tasks
1. **T-001** [backend] Add the TypeScript and vitest configuration.
   - Files: `mcp/tsconfig.json`, `mcp/vitest.config.ts`
   - Covers: FR-036
   - Check: `npx tsc --showConfig -p tsconfig.json` in `mcp/` exits 0, and the output has no `paths` key.
2. **T-002** [backend] Write the API client: `DevDigestApi`, the local response schemas, `DevDigestApiError`, the route allow-list and `resolveApiUrl`.
   - Files: `mcp/src/api.ts`
   - Covers: FR-031, FR-033, FR-034, FR-035, FR-036
   - Check: `test/api.test.ts` asserts these cases:
     - `resolveApiUrl()` returns `http://127.0.0.1:13001`.
     - `resolveApiUrl('http://example.com')` throws.
     - A rejected fetch gives `kind: 'unreachable'`.
     - A 429 gives `kind: 'http', status: 429`.
     - A bad shape gives `kind: 'bad_response'`.
     - `listAgents()` output has no `system_prompt` key.
3. **T-003** [backend] Write the error helpers and the actionable message mapping.
   - Files: `mcp/src/errors.ts`
   - Covers: FR-027, FR-028, FR-029, FR-030, FR-031, FR-032
   - Check: the `tools.test.ts` error cases (T-009) pass. `npm run typecheck` exits 0.
4. **T-004** [backend] Write PR and agent resolution.
   - Files: `mcp/src/resolve.ts`
   - Covers: FR-009, FR-010, FR-011, FR-012, FR-028, FR-029
   - Check: `tools.test.ts` asserts that an unknown agent lists all 4 names, a disabled agent produces no POST in the `calls` log, and an `id: null` pull gives the sync hint.
5. **T-005** [backend] Write the poll loop with an injectable clock and sleep.
   - Files: `mcp/src/poll.ts`
   - Covers: FR-014, FR-015, FR-016, FR-017
   - Check: `test/poll.test.ts` asserts these cases:
     - `running→running→done` returns terminal after 3 polls.
     - A fake `now` past `timeoutMs` returns `timeout` and no cancel.
     - An aborted signal returns `aborted`.
     - A run missing from the list returns `missing`.
     - `onTick` is called once per poll.
6. **T-006** [P] [backend] Write the tool input/output schemas, including the blast-radius homework interface.
   - Files: `mcp/src/tool-schemas.ts`
   - Covers: FR-005, FR-008, FR-018, FR-021, FR-024, FR-026
   - Check: `npm run typecheck` exits 0.
7. **T-007** [backend] Register the 5 tools with descriptions and annotations, and write the handlers: one start per call, poll, cancel on abort, timeout text, findings summarizing, dismissed filter, latest-per-agent selection, conventions filter and the blast stub.
   - Files: `mcp/src/tools.ts`
   - Covers: FR-003, FR-004, FR-005, FR-006, FR-007, FR-008, FR-013, FR-015, FR-016, FR-017, FR-018, FR-019, FR-020, FR-021, FR-022, FR-023, FR-024, FR-025, FR-026, FR-032
   - Check: `npm run typecheck` exits 0, and `test/tools.test.ts` passes.
8. **T-008** [backend] Startup hardening and timeout env.
   - Files: `mcp/src/index.ts`
   - Covers: FR-001, FR-017, FR-034, FR-035
   - Check: `DEVDIGEST_API_URL=http://example.com npm start` exits 1 with the reason on stderr. `npm start` with the API stopped stays up, and `--cli … tools/list` works (SC-003).
9. **T-009** [backend] Write the fake API and the test suites.
   - Files: `mcp/test/helpers/fake-api.ts`, `mcp/test/api.test.ts`, `mcp/test/poll.test.ts`, `mcp/test/tools.test.ts`, `mcp/test/acceptance.test.ts`
   - Covers: FR-001 to FR-036 (per Test plan)
   - Check: `npm test` in `mcp/` exits 0 (SC-002, SC-006).
10. **T-010** [P] [backend] Add the CI workflow.
    - Files: `.github/workflows/mcp.yml`
    - Covers: FR-036
    - Check: the file has `paths: ['mcp/**', '.github/workflows/mcp.yml']` under both `push` (branches main) and `pull_request`, `working-directory: mcp`, `cache-dependency-path: mcp/package-lock.json`, and the steps `npm ci`, `npm run typecheck`, `npm test` (SC-009).
11. **T-011** [P] [backend] Write the module docs.
    - Files: `mcp/CLAUDE.md`, `mcp/INSIGHTS.md`, `mcp/docs/tools.md`
    - `CLAUDE.md` covers Map, Stack, Conventions (stdout reserved, local schemas, the allow-list, no server imports), Gotchas (disabled-agent guard, `GET /repos/:id/pulls` side effect, 429 mapped by status) and Pointers.
    - `INSIGHTS.md` uses the empty section headings of `reviewer-core/INSIGHTS.md:1-12`.
    - `docs/tools.md` covers the tool catalogue, the env vars (`DEVDIGEST_API_URL`, `DEVDIGEST_RUN_TIMEOUT_MS`), the Inspector steps and the Claude Code connect steps.
    - Covers: FR-036
    - Check: every relative link in the three files resolves to an existing file.
12. **T-012** [backend] Register the package in the root docs.
    - Files: `CLAUDE.md`, `TESTING.md`, `README.md`
    - Root `CLAUDE.md`:
      - Add the Map row `mcp/` | `@devdigest/mcp`: local stdio MCP server, a thin client of the API.
      - Change "Four independent packages" to five, and the npm list to "`reviewer-core/`, `e2e/` and `mcp/`".
      - Add the Commands row `mcp/` | `npm start` · `npm run inspect` | `npm test` | `npm run typecheck`.
      - Add the Naming tests bullet "`mcp/test/`: named after the source file".
    - `TESTING.md`: add the suite-map row `mcp | mcp/ | unit (in-memory MCP client, fake fetch) | vitest | mcp.yml | no`, plus a "What each suite covers" paragraph.
    - `README.md`: add the package-table row (`README.md:12-19`).
    - Covers: FR-036
    - Check: a grep for `mcp/` in each of the three files shows the new row.
13. **T-013** [backend] Connect to Claude Code (project scope).
    - Files: `.mcp.json` (written by the CLI, not by hand)
    - Command, run from the repo root: `claude mcp add --transport stdio --scope project --env DEVDIGEST_API_URL=http://127.0.0.1:13001 devdigest -- mcp/node_modules/.bin/tsx mcp/src/index.ts`
    - Covers: FR-036
    - Check: `claude mcp list` shows `devdigest` connected (SC-007).
14. **T-014** [backend] Manual verification. No files.
    1. Run `./scripts/dev.sh`.
    2. In `mcp/`, run `npx @modelcontextprotocol/inspector --cli tsx src/index.ts --method tools/list` (SC-003).
    3. Run `… --method tools/call --tool-name list_agents` (SC-004).
    4. Run `… --tool-name get_findings --tool-arg repo=<owner/name> --tool-arg pr_number=<n>`.
    5. Stop the API and repeat `list_agents` (SC-005).
    6. Run `npm run inspect` for the UI (raise its request timeout before `run_agent_on_pr`; see Open questions).
    7. In Claude Code, after a restart, send the acceptance prompt (SC-008).
    - Covers: FR-001, FR-002, FR-027, FR-035
    - Check: SC-003, SC-004, SC-005 and SC-008 observed.

Parallelism note: T-006, T-010 and T-011 touch no file shared with each other or with T-002 to T-005. T-003, T-004 and T-005 depend on T-002's types, so they are not `[P]`.

## Test plan
### Backend
Suite: a new **mcp** suite (vitest, node environment, no Docker, no network). Mock the outside world (`TESTING.md:16-17` philosophy): the API is replaced by `test/helpers/fake-api.ts` injected as `fetchImpl`. MCP is exercised through `InMemoryTransport.createLinkedPair()` + `Client`. `ToolOptions` injects `sleep: async () => {}` and a stepping `now`, so the default 60 s client timeout is never approached.

- `test/api.test.ts` (FR-031, FR-033, FR-034). Happy path: `listAgents()` parses and strips `system_prompt`. Edges that matter: an unreachable fetch maps to `unreachable`, a 429 maps by status with a non-envelope body, a non-loopback URL is rejected, and a route outside the allow-list throws.
- `test/poll.test.ts` (FR-014 to FR-017). Happy path: terminal after N polls. Edges: timeout without cancel, abort, and a missing run.
- `test/tools.test.ts` (FR-002 to FR-008, FR-011 to FR-013, FR-016, FR-019 to FR-030, FR-032). These cases go through the in-memory client:
  - `tools/list` returns exactly 5 tools with the expected annotations, and neither `list_prs` nor `list_repos` (FR-003, FR-004, FR-006, FR-007).
  - The server instructions are non-empty and at most 4096 chars (FR-002).
  - A disabled agent produces no POST in the call log (FR-012).
  - The POST body equals `{agentId}` (FR-013).
  - A reaped run with `error: null` gives the "interrupted" text (FR-019).
  - `get_findings` excludes the dismissed CRITICAL and keeps the null-agent bucket (FR-020 to FR-022).
  - `get_findings` with a `run_id` that is still running gives "still running" (FR-023).
  - `get_conventions` defaults to `accepted`, and an empty result gives the scan hint (FR-024, FR-025).
  - `get_blast_radius` returns `isError` and the call log stays empty (FR-026).
  - The unreachable, repo-not-imported, PR-not-synced and 429 texts (FR-027 to FR-030).
  - An aborted call sends exactly one `POST /runs/:id/cancel` (FR-016). Use `client.callTool(…, { signal })` with an `AbortController`.
- `test/acceptance.test.ts` (scenario; SC-006, FR-009, FR-014, FR-018): `list_agents` → `run_agent_on_pr({repo, pr_number: 3, agent: 'security reviewer'})` → `get_findings({repo, pr_number: 3, run_id})`. It asserts the ordered call log, `status: 'done'`, and `counts.critical` equal to the fake review's non-dismissed CRITICAL count. It also asserts that the progress notification count is at least 1 when `onprogress` is passed.

### Frontend
None.

### e2e
None. A browser flow cannot drive an MCP client, and the server routes are already covered by `server-integration`. Manual verification is T-014.

**Not worth a test:**
- `index.ts` process wiring (stdout purity, exit code). The Inspector CLI (SC-003, SC-005) and the T-008 manual check cover it, and spawning a child process in vitest adds flakiness for little value.
- Description wording. Only its presence is checked.
- The doc files.

## Risks
- **Response drift without compile-time contract** (likelihood medium, impact medium). Server DTOs change and the MCP is not recompiled against them. Mitigation: narrow `z.object` schemas, which ignore new keys; FR-031 surfaces a clear "unexpected response from <route>" instead of wrong data; `mcp/CLAUDE.md` Gotchas lists the routes to re-check when `reviews/helpers.ts` or `contracts/*` change.
- **Read tools trigger a GitHub sync** (likelihood high when a token is set, impact low). `GET /repos/:id/pulls` upserts PRs and does up to 10 detail fetches (`pulls/routes.ts:41-89`), so a "read-only" tool writes cache rows and may be slow. Mitigation: a 30 s per-request timeout (A-7), documented in `mcp/CLAUDE.md`. If it matters later, a server route to look up a PR by number is a separate task.
- **Server runs disabled agents** (likelihood certain when an id is sent, impact medium). Mitigation: the FR-012 guard in the MCP, with a test.
- **Long blocking call** (likelihood medium, impact low). Reviews take minutes, and Inspector/SDK clients default to a 60 s timeout. Mitigation: progress notifications (FR-015), the configurable cap (FR-017), the timeout text pointing to `get_findings`, and an Open question for Inspector settings.
- **Stale reaper semantics** (likelihood low, impact low). A run killed by an API restart stays `running` until the API boots again (`server/CLAUDE.md:36`), so polling continues until the cap. Mitigation: the cap, plus the unreachable mapping when the API is down.
- **SDK API names differ from the caller-reported facts** (likelihood low, impact low). Mitigation: typecheck at T-002/T-007, and adapt `tools.ts` only.
- **`.mcp.json` cwd assumption** (likelihood low, impact medium: the server fails to start). Mitigation: verify in T-013 and fall back to absolute paths.

## Deviations
| Convention | Where | Why it is broken |
|------------|-------|------------------|
| Spec location rule (2+ modules → root `specs/`) | `mcp/specs/mcp-server.md` | Requested explicitly by the caller. All code lives in the new `mcp/` module. The root files touched (`CLAUDE.md`, `TESTING.md`, `README.md`, `.github/workflows/mcp.yml`, `.mcp.json`) only register the package. |
| Contracts come from `@devdigest/shared` | `mcp/src/api.ts` local schemas | `ReviewDto` is not in shared, the MCP needs narrower shapes, and an alias would couple a standalone package to a full checkout and the zod path trick (Design → Contract changes). |
| Area tags `[shared]/[backend]/[frontend]` | all tasks tagged `[backend]` | `mcp/` is a Node package that fits neither server nor client. It is a one-module task, so it keeps a single area. |
