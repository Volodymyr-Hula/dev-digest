<!-- planner-spec -->
# Spec: Blast Radius (PR Overview block + MCP `get_blast_radius`)

## Goal
A reviewer sees the diff, but not what else in the repo the change can affect. This feature adds a **Blast radius** block to the PR page Overview tab and an MCP tool `get_blast_radius`. Both show the same map, read from the persistent repo-intel index with no LLM:
- symbols declared in the changed files;
- their callers, as `file:line` links to GitHub at the head SHA;
- the HTTP endpoints and crons that may depend on them.

The block also shows a "Prior PRs touching these files" list, a Tree/Graph toggle, and an incomplete-index badge with a resync button.

## Non-goals
- No LLM summary or LLM call anywhere in the blast or prior-PR paths. The summary is a count string.
- No change to the indexer pipeline (`repo-intel/pipeline/*`): no new extraction, no new tables, no migration.
- No transitive *caller* listing. Callers are direct references; `BFS_DEPTH` is used only to attribute endpoints/crons through importers (FR-006).
- `repo_too_large` is not emitted in this iteration (see Assumptions A-03). The UI keeps a text for it.
- No embedding of blast into `PrBrief` generation. `PrBrief` only has to stay schema-valid.
- No authentication changes. The API stays loopback-only.

## Context
Verified in this run unless marked *(caller-reported, not re-read)*.

**repo-intel facade**
- `getBlastRadius` tries the persistent index first and falls back to ripgrep: `server/src/modules/repo-intel/service.ts:220-226`. Quote: "if (this.container.config.repoIntelEnabled && changedFiles.length > 0) { const persistent = await this.tryPersistentBlast(...)".
- The fallback is always tagged `no_data`: `service.ts:228-234` and `:297-303`. Quote: "degraded: true, reason: 'no_data'". It already skips the declaring file: `:273`. Quote: "if (r.fromPath === sym.file) continue; // skip the decl's own file". It sets `viaSymbol: sym.name` only, with no decl file: `:278-284`.
- `tryPersistentBlast` returns `null` unless status is `full|partial`: `service.ts:319-320`. Partial is served as `degraded: false`: `:384-390`. The caller cap is **global**: `service.ts:386` "callers: callers.slice(0, MAX_CALLERS_PER_SYMBOL)". Callers are sorted by rank desc: `:372`. `factsByFile` is built only for caller files that have a `file_facts` row: `:376-382`.
- The facade takes the whole Container (legacy): `service.ts:104-106`. It has no logger. `getRepoMap` already emits `flag_off`: `service.ts:406-407`.
- `getResolvedCallers` selects `fromPath, toSymbol, line, rank`, with **no `declFile` in the projection**, and inner-joins `file_rank`: `server/src/modules/repo-intel/repository.ts:503-531` (join `:517-523`). Row type: `repository.ts:126-131`.
- `tryGetIndexState` marks only `degraded|failed` as degraded, and takes `degradedReason` from `stats` or `'index_failed'`: `repository.ts:218`, `:230-231`. It returns `null` on a missing row or table: `:211`, `:234-238`.
- The pipeline stamps a missing clone as status `degraded` with `degradedReason: 'no_data'`: `server/src/modules/repo-intel/pipeline/full.ts:87-91`. Status is `full` vs `partial` only by soft budget, graph failure or parse errors: `full.ts:253-254`. Walk stats (incl. `bounded`) go into `stats` JSON: `full.ts:255-256`. `bounded` counts files over `MAX_INDEXED_FILES`: `pipeline/walk.ts:65-67`. It is **not** projected by `tryGetIndexState` and does not change status.
- Types:
  - `DegradedReason` is `'flag_off'|'index_failed'|'index_partial'|'repo_too_large'|'no_data'`: `server/src/modules/repo-intel/types.ts:27-32`.
  - `BlastCallerRow`: `types.ts:63-72`.
  - `BlastResult`: `types.ts:74-87`.
  - Facade method: `types.ts:147`.
- Limits:
  - `MAX_CALLERS_PER_SYMBOL = 20`: `server/src/modules/repo-intel/constants.ts:30`.
  - `BFS_DEPTH = 2`: `constants.ts:49`. Today it is used only by `getCriticalPaths`: `service.ts:661-686`.
- Flag: `repoIntelEnabled: parsed.REPO_INTEL_ENABLED !== 'false'`: `server/src/platform/config.ts:106`.
- Existing facade degraded test stubs `repo` with `getRepoBasics`/`tryGetIndexState` and accepts any reason: `server/test/repo-intel-facade-degraded.test.ts:18-41`, `:54-65`.

**Composition / patterns**
- `ContainerOverrides.repoIntel`: `server/src/platform/container.ts:58-59`. Override-first `repoIntel` getter: `:138-142`.
- Narrow-deps service getter pattern: `container.ts:165-169`. Quote: "this._smartDiff ??= new SmartDiffService({ repo: this.reviewRepo })".
- The `github()` getter throws `ConfigError('GITHUB_TOKEN is not configured')`: `container.ts:204-212`.
- Logger pattern: route passes `req.log` to the service: `server/src/modules/intent/routes.ts:30`. Pino-compatible logger type: `server/src/modules/intent/types.ts:20-23`.
- Server INSIGHTS:
  - Use `safeParse` + plain `Error` for a response guard (`.parse` → 422): `server/INSIGHTS.md:29`.
  - Reuse `reviewRepo.getPull/getPrFiles` via a local narrow interface: `server/INSIGHTS.md:16`.
  - `vi.spyOn(app.container.reviewRepo, …)` for failure injection: `server/INSIGHTS.md:7`.
- Smart-diff module, the template for the new module: `container.ts:40` imports `../modules/smart-diff/service.js`. The it-test exists: `server/test/smart-diff.it.test.ts`. Its `routes/helpers/types` files are *(caller-reported, not re-read)*.

**Contract**
- `BlastRadius { changed_symbols, downstream[{symbol, callers[{name,file,line}], endpoints_affected, crons_affected}], summary }`: `server/src/vendor/shared/contracts/brief.ts:104-132`. It has no `degraded`/`reason`.
- `PrHistory`: `brief.ts:152-166`.
- `PrBrief` embeds `blast: BlastRadius` and `history: PrHistory`: `brief.ts:204-210`.
- Contract test parses `BlastRadius` and `PrHistory`: `server/test/contracts.test.ts:71-95`.
- Client copy exists: `client/src/vendor/shared/contracts/brief.ts`. Its Blast/PrHistory section is byte-identical to the server copy (caller-verified diff, see below). The client re-exports type `PrBrief`: `client/src/lib/types.ts:35`.
- Client INSIGHTS: `import type` only from `@devdigest/shared`: `client/INSIGHTS.md:26`. Pass `retryLabel` with `onRetry`: `client/INSIGHTS.md:16`. A shared component calls a non-`shell` namespace only in a child: `client/INSIGHTS.md:24`.

**MCP**
- Stub input `getBlastRadiusInput = { repo, pr_number: prNumber }` and output schema: `mcp/src/tool-schemas.ts:84-85`.
- Registration with input/output schema: `mcp/src/tools.ts:290-291`.
- Docs homework note: `mcp/docs/tools.md:79`.
- Spec notes: `mcp/specs/mcp-server.md:36`, `:151`.
- Gotcha "`get_blast_radius` is a stub": `mcp/CLAUDE.md` Gotchas.
- `structuredContent` is required on non-error results: `mcp/INSIGHTS.md:18`.

**Resolved by the caller in this session** (cited as reported; spot-checked where marked):
- `ReviewRepository.getPull(workspaceId, prId): PullRow | undefined`, `getRepo(repoId)` and `getPrFiles(prId)` are at `server/src/modules/reviews/repository.ts:31-41`. `PullRow` has `repoId`, `headSha` and `number` (`server/src/db/schema/pulls.ts:12,20`).
- `file_edges(repo_id, from_file, to_file)` has index `file_edges_repo_to_idx (repo_id, to_file)` (`server/src/db/schema/repo-intel.ts:55-68`). The only existing read is `getEdges(repoId)`, which loads all edges (`repo-intel/repository.ts:432`).
- Index fixtures belong in `server/src/db/seed.ts`, the single source of truth (`e2e/specs/seed-fixtures.md:3`).
  - The seeded repo has `clonePath: null`.
  - PR children are inserted only inside `if (!pr)` (`seed.ts:99-176`).
- `useRepoIntelStatus(repoId, poll)` polls every 1500 ms only when `poll` is true.
  - Its key is `["repo-intel-state", repoId]`; status is terminal-only, so completion means `lastIndexedSha`/`updatedAt` advanced.
  - `useResyncRepoIntel` invalidates only that key (`client/src/lib/hooks/repo-intel.ts`).
- PR page: `page.tsx:82` repoFullName. `:137` renders `OverviewTab` with only `prId`/`prBody`. `:149`/`:171` pass `headSha={pr.head_sha}` to other tabs. The hooks barrel `client/src/lib/hooks/index.ts` exports `./smart-diff` last.
- The Blast/PrHistory section of `brief.ts` is byte-identical between the server and client copies (diff).
- `git log -- <path>` is the only form the port supports (`server/src/adapters/git/simple-git.ts:258`). History simplification drops merge commits there, so a local log cannot see "Merge pull request #N" on this merge-commit fork. Merge-commit author ≠ PR author.

**GitHub port (verified)**
- `GitHubClient` has 10 methods; none lists commits or PRs by path: `server/src/vendor/shared/adapters.ts:143-167`.
- A client copy of the file exists: `client/src/vendor/shared/adapters.ts` (glob).
- `OctokitGitHubClient implements GitHubClient` and imports `withRetry, withTimeout` from `platform/resilience.js`: `server/src/adapters/github/octokit.ts:15,29`. Every call is wrapped `withRetry(() => withTimeout(…))`, e.g. `:37-38`.
- `MockGitHubClient implements GitHubClient` with `MockGitHubOptions`: `server/src/adapters/mocks.ts:130-145`.
- `resilience.ts` reads the HTTP status by shape (`err.status ?? err.statusCode ?? err.response.status`) and retries on 429 or ≥500: `server/src/platform/resilience.ts:36-40`.
- No runtime switch selects `MockGitHubClient` outside tests (grep `MockGitHubClient` in `server/src` → only its declaration `mocks.ts:138`).
- `scripts/e2e.sh` configures no `GITHUB_TOKEN` (grep → no match).

**Library facts**: Context7 was not used. The plan relies on no new library API: hand-rolled SVG, existing zod 3, Fastify, TanStack Query.

## Requirements
Priority tags map to the assignment: P1 = acceptance, P2 = quality bar, P3 = extras (all in scope by user decision).

### Shared
- **FR-001** [P2] The shared `BlastRadius` contract shall accept the additive optional fields:
  - `degraded`, `reason`, `limits`, `counts`;
  - per-downstream `file`, `kind`, `rank`, `callers_truncated`;
  - per-caller `rank`.

  A legacy object without them must still parse, so `PrBrief` stays valid.
- **FR-002** [P2] The client copy `client/src/vendor/shared/contracts/brief.ts` shall contain the same Blast-radius and prior-PR schema text as the server copy.
- **FR-003** [P3] A shared `PriorPrsResponse` schema shall extend `PrHistory` with optional `degraded` and `reason` (`no_github_token|github_failed|rate_limited`). `PrHistory` and `PrHistoryItem` stay unchanged.
- **FR-047** [P3] The `GitHubClient` port shall gain `listPullsTouchingPaths(repo, paths, opts)`, implemented in `OctokitGitHubClient` with `withRetry`/`withTimeout` and in `MockGitHubClient` with configurable data. The client copy of `adapters.ts` shall receive the same interface text.

### Backend: repo-intel facade
- **FR-004** [P2] When the index status is `partial`, `getBlastRadius` shall return the persistent data with `degraded: true, reason: 'index_partial'`.
- **FR-005** [P2] When the persistent index is not used, the fallback result shall carry a reason:
  - `flag_off` when `config.repoIntelEnabled` is false;
  - `state.degradedReason ?? 'index_failed'` when the index row status is `degraded|failed`;
  - `no_data` when there is no index row.
- **FR-006** [P2] On the persistent path, `factsByFile[callerFile]` shall hold the union of that file's facts and the facts of its importers, up to `BFS_DEPTH - 1` further hops over `file_edges`. Endpoints reached through a routes file that imports the caller then count.
- **FR-007** [P2] `getBlastRadius` shall cap callers to `MAX_CALLERS_PER_SYMBOL` **per (viaFile, viaSymbol) group**, keeping the highest-rank callers. Today the cap is global.
- **FR-008** [P2] The facade must not return a caller whose `file` equals the declaring file (`viaFile`) of its `viaSymbol`, on either path.
- **FR-009** [P2] Every `BlastCallerRow` shall carry `viaFile`, the declaring file of `viaSymbol`. The persistent path takes it from `references.decl_file`; the fallback takes it from `sym.file`.
- **FR-010** [P2] `BlastResult` shall carry `source: 'persistent' | 'fallback'` and `indexStatus` (the index row status, or `'none'`).
- **FR-011** [P2] The persistent path must not read the clone, parse AST, or rebuild any graph. It uses only repository reads.

### Backend: blast-radius module
- **FR-012** [P1] `GET /pulls/:id/blast` shall return `BlastRadius` for the PR's changed files (`pr_files`). It returns 404 `not_found` when the PR is not in the workspace.
- **FR-013** [P1] The route shall group callers by changed symbol: one `downstream` entry per changed symbol, with its callers as `{name, file, line, rank}`.
- **FR-014** [P1] Each `downstream` entry shall list the deduplicated, sorted `endpoints_affected` from its callers' `factsByFile` entries. A missing `factsByFile` or a missing key counts as empty.
- **FR-015** [P3] Each `downstream` entry shall list `crons_affected` separately from endpoints, from the same source as FR-014.
- **FR-016** [P3] `downstream` shall be sorted by `rank` (max caller rank) desc, then caller count desc, then symbol name asc.
- **FR-017** [P1] The response shall carry `counts {symbols, callers, endpoints, crons}` and a `summary` string built only from those counts.
- **FR-018** [P2] The response shall carry `limits {max_callers_per_symbol, bfs_depth}`, read from `repo-intel/constants.ts`.
- **FR-019** [P2] The response shall pass the facade's `degraded` and `reason` through unchanged.
- **FR-020** [P2] The service shall `safeParse` the response with `BlastRadius`. On failure it throws a plain `Error` (→ 500), never a ZodError (→ 422).
- **FR-021** [P2] Each request shall log one info line with:
  - `prId`, `repoId`, `source`, `indexStatus`, `reason`;
  - the symbol and caller counts;
  - the message `blast: served from persistent index` or `blast: served from fallback`.
- **FR-022** [P2] The blast path must not call any LLM provider.

### Backend: prior PRs
- **FR-023** [P3] `GET /pulls/:id/prior-prs` shall return `PriorPrsResponse` built from GitHub REST:
  - for each changed path, `GET /repos/{o}/{r}/commits?path=…`;
  - for each distinct commit sha, `GET /repos/{o}/{r}/commits/{sha}/pulls`.

  It keeps only merged PRs (`merged_at` not null), excludes the current PR number, sorts by `merged_at` desc and maps to `PrHistoryItem` (`notes: ''`).
- **FR-024** [P3] Each prior PR shall carry `files_overlap`: the union of the changed paths whose commits led to that PR, deduplicated by PR number.
- **FR-025** [P3] The prior-PR lookup shall cap at `PRIOR_PRS_MAX_FILES = 10` paths, `PRIOR_PRS_COMMITS_PER_PATH = 10` commits per path, and `PRIOR_PRS_MAX_RESULTS = 10` PRs returned. The constants live in the module's `constants.ts`.
- **FR-026** [P3] When GitHub is unavailable, the route shall return 200 with `history: []`, `degraded: true` and a `reason`. It never returns 5xx for these:
  - `no_github_token`: `container.github()` throws `ConfigError`;
  - `rate_limited`: error status 429, or 403 with rate-limit exhaustion;
  - `github_failed`: any other GitHub error.
- **FR-046** [P3] The service shall cache a successful (non-degraded) prior-PR result in memory, keyed by `(repoId, PR number, headSha)` (PR number added after pr-self-review: the cached history excludes the requesting PR), for `PRIOR_PRS_CACHE_TTL_MS = 10 min`. A repeat page load within the TTL makes no GitHub call. Degraded results are not cached.

### Frontend
- **FR-027** [P1] The Overview tab shall render a "Blast radius" block.
- **FR-028** [P1] The block shall show a summary row: N symbols, N callers, N endpoints, N crons, from `counts`.
- **FR-029** [P1] Under each changed symbol, the block shall list its callers as `file:line` links.
- **FR-030** [P1] Each caller link shall open `githubBlobUrl(repoFullName, headSha, file, line)` in a new tab.
- **FR-031** [P1] Under each symbol's callers, the block shall render its endpoints as chips.
- **FR-032** [P3] Crons shall render as chips separate from the endpoint chips.
- **FR-033** [P1] When `counts.callers === 0` and the result is not degraded, the block shall show the `blast.noDownstream` empty-state text.
- **FR-034** [P1] When `degraded` is true, the block shall show a badge with the reason text from the degraded matrix.
- **FR-035** [P3] For reasons `index_partial`, `index_failed` and `no_data`, a resync button shall appear next to the badge. It calls `POST /repos/:id/resync`.
- **FR-036** [P3] After a resync succeeds, the panel shall poll the index state with `useRepoIntelStatus(repoId, true)`. Polling stops when `lastIndexedSha` or `updatedAt` differs from the pre-resync value, or after 2 min. On a change, the panel invalidates the blast query.
- **FR-037** [P3] Each symbol node shall be collapsible through a disclosure button with `aria-expanded`.
- **FR-038** [P3] A Tree/Graph toggle (`view.tree` / `view.graph`) shall switch to an SVG graph. The graph has 3 columns (changed symbol → caller → endpoint/cron), cubic-bezier edges and a legend.
- **FR-039** [P3] The Overview tab shall render a "Prior PRs touching these files" list from `GET /pulls/:id/prior-prs`, with its own empty and degraded text.
- **FR-040** [P2] The "top N" callers hint shall use `limits.max_callers_per_symbol` from the response. The component must not hard-code 20.
- **FR-041** [P3] Every user-facing string of the block shall come from `client/messages/en/blast.json`.

### MCP
- **FR-042** [P1] The `get_blast_radius` tool shall resolve `{repo, pr_number}` to a pull id, call `GET /pulls/:id/blast`, and return the response as `structuredContent` plus a JSON text block.
- **FR-043** [P2] For an unknown repo or PR, the tool shall return an `isError` result whose text names the missing repo/PR.
- **FR-044** [P2] The tool shall keep `readOnlyHint: true`. Its description shall be at most 2 sentences and start with when to call it.

### e2e + demo
- **FR-045** [P1] Deterministic index fixture rows for the seeded PR shall make flow `e2e/flows/11-blast-radius.flow.json` show ≥2 callers and ≥1 endpoint chip with no live indexer. The rows cover `repo_index_state` `full`, `symbols`, `references` with `decl_file`, `file_rank`, `file_facts` and `file_edges`.

## Success criteria
- **SC-001** `GET /pulls/<seeded PR>/blast` returns 200. The body passes `BlastRadius.safeParse` with `counts.callers ≥ 2` and `counts.endpoints ≥ 1` (it-test).
- **SC-002** With index status `partial`, the facade returns `degraded: true, reason: 'index_partial'` (unit test). With the flag off it returns `reason: 'flag_off'`. With a `failed` row it returns `'index_failed'`. With no row it returns `'no_data'`.
- **SC-003** For 25 callers of symbol A and 3 of symbol B, the facade returns 20 for A and 3 for B (unit test).
- **SC-004** No returned caller has `file === viaFile` (unit test on both paths).
- **SC-005** The mapping unit test turns flat callers into grouped `downstream` with the expected endpoints/crons, order and counts.
- **SC-006** `GET /pulls/<unknown>/blast` returns 404 with `error.code = 'not_found'` (it-test).
- **SC-007** A client test asserts the caller link `href` is `https://github.com/<owner>/<repo>/blob/<head_sha>/<file>#L<line>`.
- **SC-008** A client test asserts the badge text and the resync button for `index_partial`, and no resync button for `flag_off`.
- **SC-009** The MCP test asserts `get_blast_radius` returns `structuredContent.counts` equal to the faked API body. An unknown PR yields `isError: true`.
- **SC-010** `./scripts/e2e.sh` passes flow 11.
- **SC-011** `pnpm typecheck` exits 0 in `server/` and `client/`. `npm run typecheck` exits 0 in `mcp/` and `e2e/`.
- **SC-012** One API request to `/pulls/:id/blast` on an indexed repo logs exactly one line containing `served from persistent index`, and no indexer log lines.

## Constraints
- **Onion rules**:
  - The route handler does only `schema` → `getContext` → one service call.
  - The new service takes narrow deps: `{ reads, repoIntel }`, plus a lazy `github` for prior PRs.
  - It is wired in a Container getter.
  - The module imports only `repo-intel/constants.ts` and `repo-intel/types.ts` from another module (rule 5).
  - SQL only in `repo-intel/repository.ts`.
- **Contract mirror**: `server/src/vendor/shared/contracts/brief.ts` and `server/src/vendor/shared/adapters.ts` (new port method + DTO) are the source of truth. The same text goes into `client/src/vendor/shared/contracts/brief.ts` and `client/src/vendor/shared/adapters.ts`.
  `reviewer-core` consumes the server copy by alias. The changes are additive: optional schema fields, plus one new port method that no reviewer-core code implements. Nothing in reviewer-core changes (`grep` shows no reviewer-core use of these schemas; see the file list in Context).
- **GitHub calls**: only through the `GitHubClient` port, resolved lazily (`github: () => container.github()`) so boot works without a token (onion §4).
- **Client**:
  - `import type` only from `@devdigest/shared`.
  - Files follow the `client-layout` skill.
  - No new dependency: the graph is hand-rolled SVG.
- **MCP**:
  - No imports from `server/`; the response schema is a narrow local zod schema in `mcp/src/api.ts`.
  - The route is added to `ALLOWED_ROUTES`.
  - stdout is reserved for the protocol.
- **Protected files**: no migration (no schema change). No lockfile change (no new deps). The seed change is in `server/src/db/seed.ts` (not protected).
- **CI**: `mcp.yml` path filter is `mcp/**` only *(caller-reported)*. No new cross-package alias is added, so no filter change.

## Assumptions
- **A-01** The route path is `GET /pulls/:id/blast` (pull uuid). It matches the MCP allow-list regex `^/pulls/[^/]+/blast$`.
- **A-02** The changed-file list is `pr_files` paths via `reviewRepo.getPrFiles(prId)`. Removed files are included: their symbols still exist in the index at the last indexed SHA.
- **A-03** `repo_too_large` is not emitted. `stats.bounded` is persisted (`full.ts:255-256`, `walk.ts:65-67`), but `tryGetIndexState` does not project it and status stays `full`. Emitting it would need a repository change that the task did not ask for.
- **A-04** For a no-clone row (status `degraded`, `degradedReason: 'no_data'`, `full.ts:87-91`), the fallback reason is `no_data`. It uses `state.degradedReason ?? 'index_failed'`, consistent with `repository.ts:230-231`.
- **A-05** The declaring-file filter lives in the facade (FR-008). The facade is the single source both consumers (UI route, MCP via route) read. The fallback already filters there (`service.ts:273`), so one rule covers both paths.
- **A-06** `BFS_DEPTH` is honoured through endpoint/cron attribution over importers (FR-006), not through transitive caller lists. This keeps the caller list precise and the response small.
- **A-07** (user decision) Prior PRs come from **GitHub REST**: `commits?path=` per file, then `commits/{sha}/pulls` per distinct sha. The local `git log -- path` drops merge commits on this fork and reports the merger as author (Context).
  - The port gets **one coarse method** `listPullsTouchingPaths(repo, paths, { commitsPerPath }) → { path, pulls: PathPull[] }[]`, not two primitives. The core needs "PRs that touched these paths"; the N+1 fan-out and the per-call sha memo are transport detail and belong in the adapter.
  - Two primitives would leak GitHub's call shape into the core (onion rule 6) and need two mock methods.
  - Domain rules stay in the service helper `toPriorPrs`: merged-only, exclude own PR, dedupe, union of overlap, sort, cap.
- **A-08** The TTL cache sits in the **service**, not the adapter:
  - the key `(repoId, headSha)` is domain knowledge the adapter does not have;
  - the adapter instance is shared with every other GitHub use and is rebuilt when the token changes;
  - the service is a lazily cached Container singleton, so the map lives for the process.

  The cache is bounded to 100 entries (FIFO eviction).
- **A-09** The summary string is English, built server-side for MCP (`"3 symbols · 5 callers · 2 endpoints · 1 cron"`). The UI renders its own i18n labels from `counts`.
- **A-10** e2e has no GitHub token or mock switch (Context), so flow 11 asserts only that the Prior PRs section title renders and settles into one of its states (list, empty or degraded). The deterministic prior-PR list is covered by the it-test with `MockGitHubClient` (see OQ-08).
- **A-11** Index fixture rows are seeded in `server/src/db/seed.ts` **outside** the `if (!pr)` block (`seed.ts:99-176`), each with an idempotent insert (`onConflictDoNothing` or delete-then-insert per repo). Re-running `pnpm db:seed` on an existing DB then adds them.

## Edge cases
- PR has 0 changed files → `counts` all 0, `degraded` from the facade (`no_data`), so only the degraded badge shows, not the empty-state text (FR-033 requires `!degraded`; "no callers" is unproven without an index — user decision 2026-12-01). New.
- Same symbol name declared in two changed files → separate `downstream` entries keyed by `viaFile` (FR-009, FR-013).
- A caller file with no `file_rank` row is dropped by the inner join (`repository.ts:517-523`). Known recall loss; see Risks.
- A changed file calls a symbol in another changed file → a valid caller, kept. Only the declaring file itself is excluded (FR-008).
- A caller file with no `file_facts` row → no chips, no error (FR-014).
- More than 20 callers → capped. `callers_truncated: true` shows the "top {limit}" hint (FR-007, FR-040).
- Unknown or other-workspace PR → 404 (FR-012). MCP unknown repo/PR → `isError` (FR-043).
- Index rebuilt after a resync → the panel polls `["repo-intel-state", repoId]` until `lastIndexedSha`/`updatedAt` advances (cap 2 min), then invalidates the blast key (FR-036). The resync never completes (no clone, as in e2e) → polling stops at 2 min and the badge stays.
- Prior PRs: no token → `no_github_token`; 429/403 rate limit → `rate_limited`; other errors → `github_failed`. Each is a degraded 200 and is not cached (FR-026, FR-046).
- The PR's own number appears among the commit PRs → excluded (FR-023).
- An unmerged/closed PR is returned by `commits/{sha}/pulls` → dropped (FR-023).
- The same PR is reached from 2 paths → one item with both paths in `files_overlap` (FR-024).
- The seeded repo has `clonePath: null`, so the blast fallback never reads a clone. The index fixture rows make the persistent path serve it (FR-045).
- Cron strings are raw cron expressions or `job:<kind>` *(caller-reported: `server/src/adapters/codeindex/extract.ts:202`)* → rendered verbatim in a mono chip.

## Open questions
OQ-01 to OQ-07 were resolved by the caller (see Context, "Resolved by the caller in this session").
- OQ-08 resolved (default kept): no runtime GitHub-mock switch in the production composition root; flow 11 asserts only that the Prior PRs section renders and settles (A-10). Deterministic list is covered by the it-test with `MockGitHubClient`.
- OQ-09 resolved (accepted): `secretsPath` is not env-configurable (`server/src/platform/config.ts:101`), so on a dev machine with a token flow 11 sees `github_failed` (404 for `acme/payments-api`), in CI `no_github_token`. Both are valid degraded states; `scripts/e2e.sh` is not changed.

## Design

### Shared

**Contract changes** (`server/src/vendor/shared/contracts/brief.ts`, then the same text in `client/src/vendor/shared/contracts/brief.ts`; all additive optional):

```ts
export const BlastDegradedReason = z.enum(['flag_off','index_failed','index_partial','repo_too_large','no_data']);
export const BlastCaller = z.object({ name: z.string(), file: z.string(), line: z.number().int(),
  rank: z.number().optional() });
export const DownstreamImpact = z.object({ symbol: z.string(), callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()), crons_affected: z.array(z.string()),
  file: z.string().optional(), kind: z.string().optional(), rank: z.number().optional(),
  callers_truncated: z.boolean().optional() });
export const BlastRadius = z.object({ changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact), summary: z.string(),
  counts: z.object({ symbols: z.number().int(), callers: z.number().int(),
    endpoints: z.number().int(), crons: z.number().int() }).optional(),
  limits: z.object({ max_callers_per_symbol: z.number().int(), bfs_depth: z.number().int() }).optional(),
  degraded: z.boolean().optional(), reason: BlastDegradedReason.optional() });
export const PriorPrsReason = z.enum(['no_github_token','github_failed','rate_limited']);
export const PriorPrsResponse = PrHistory.extend({ degraded: z.boolean().optional(),
  reason: PriorPrsReason.optional() });
```

**Port change** (`server/src/vendor/shared/adapters.ts`, then the same text in `client/src/vendor/shared/adapters.ts`; plain TS, no vendor types, per onion rule 6):

```ts
export interface PathPull { number: number; title: string; author: string; merged_at: string | null }
export interface PathPulls { path: string; pulls: PathPull[] }
// added to GitHubClient (adapters.ts:143-167):
/** PRs associated with the latest `commitsPerPath` commits touching each path (default branch). */
listPullsTouchingPaths(repo: RepoRef, paths: string[], opts: { commitsPerPath: number }): Promise<PathPulls[]>;
```

The adapter calls `repos.listCommits({ path, per_page: commitsPerPath })` per path, then `repos.listPullRequestsAssociatedWithCommit({ commit_sha })` once per distinct sha (memoised within the call). Each call is wrapped in `withRetry(() => withTimeout(…))` like `octokit.ts:37-38`. Errors propagate; the service classifies them.

- `PrBrief` (`brief.ts:204-210`) stays valid: every new field is optional. `PrHistory`/`PrHistoryItem` are unchanged.
- `reviewer-core`: no effect (no consumer).
- `BlastDegradedReason` mirrors the server-local `DegradedReason` (`types.ts:27-32`).

**API**

| Route | Response | Status |
|---|---|---|
| `GET /pulls/:id/blast` | `BlastRadius` (with `counts`, `limits`, `degraded?`, `reason?`) | 200, 404 `not_found`, 500 on shape guard |
| `GET /pulls/:id/prior-prs` | `PriorPrsResponse` | 200 (also when degraded), 404 `not_found` |

**Data model**: no schema change, no migration. The fixture rows go to the seed (T-015).

**Degraded matrix** (reason → UI text key → badge text → resync button):

| `reason` | key | Text | Resync |
|---|---|---|---|
| `index_partial` | `degraded.index_partial` | "Index is partial: some callers may be missing" | yes |
| `index_failed` | `degraded.index_failed` | "Index failed: showing a best-effort scan" | yes |
| `no_data` | `degraded.no_data` | "Repo not indexed yet: showing a best-effort scan" | yes |
| `flag_off` | `degraded.flag_off` | "Repo intelligence is turned off (REPO_INTEL_ENABLED=false)" | no |
| `repo_too_large` | `degraded.repo_too_large` | "Repo is larger than the index limit: results are partial" | no (not emitted, A-03) |
| none / `degraded:false` | none | no badge | no |

**Mapping algorithm** (`server/src/modules/blast-radius/helpers.ts` `toBlastRadius(result, limits)`, pure):
1. Key each changed symbol by `file|name`. Group `result.callers` by `viaFile|viaSymbol`. A caller whose key has no changed symbol is dropped.
2. For each changed symbol, build a `downstream` entry:
   - `callers`: sorted by `rank` desc, then `file`, then `line`, mapped to `{name: symbol, file, line, rank}`.
   - `rank`: max caller rank, 0 if none.
   - `callers_truncated`: `callers.length >= limits.max_callers_per_symbol`.
3. Set `endpoints_affected` to the deduplicated, sorted union of `factsByFile?.[c.file]?.endpoints ?? []` over the entry's caller files. Do the same for `crons_affected` with `.crons`.
4. Sort `downstream` per FR-016.
5. Set `counts`:
   - `symbols`: `changed_symbols.length`;
   - `callers`: sum of callers;
   - `endpoints` / `crons`: size of the distinct union across entries.
6. Build `summary` from `counts` only: `"{s} symbol(s) · {c} caller(s) · {e} endpoint(s) · {k} cron(s)"`.
7. Pass `degraded` and `reason` through. Set `limits` from constants.

**Integration**: the backend owns T-001…T-010 and T-020. The frontend (T-011…T-014) and MCP (T-016) depend only on this Shared section: the contract shapes, the two routes and the matrix. They can be built in parallel with the backend, against fixtures shaped by the zod above. e2e (T-015, T-017) needs both backend and frontend done.

### Backend

**Affected files**
- `server/src/vendor/shared/contracts/brief.ts`: modify. Contract (Shared).
- `server/src/modules/repo-intel/types.ts`: modify.
  - `BlastCallerRow.viaFile: string`.
  - `BlastResult.source: 'persistent'|'fallback'`, `indexStatus: IndexStatus | 'none'`.
- `server/src/modules/repo-intel/repository.ts`: modify.
  - `ResolvedCallerRow.declFile` + select `t.references.declFile`.
  - New narrow `getImporters(repoId, files): { fromFile, toFile }[]`: `select from_file, to_file from file_edges where repo_id = ? and to_file in (files)`. It uses `file_edges_repo_to_idx (repo_id, to_file)` (`schema/repo-intel.ts:55-68`). It does not reuse `getEdges(repoId)` (`repository.ts:432`), which loads every edge of the repo. The facade calls it once per hop, up to `BFS_DEPTH - 1` hops.
- `server/src/modules/repo-intel/service.ts`: modify.
  - FR-004…FR-011: reasons, per-symbol cap, decl-file filter, `viaFile`, `source`/`indexStatus`, importer-hop facts.
  - Extract a pure `capCallersPerSymbol(callers, max)` and `excludeDeclaringFile(callers)` into `server/src/modules/repo-intel/helpers.ts` (create) for unit tests.
- `server/src/modules/blast-radius/types.ts`: create.
  - `BlastReads`: `Pick`-style narrow interface:
    - `getPull(workspaceId, prId): Promise<PullRow | undefined>` (uses `repoId`, `headSha`, `number`);
    - `getRepo(repoId)` (owner/name for the `RepoRef`);
    - `getPrFiles(prId)`.

    Signatures are per `reviews/repository.ts:31-41`; the `PullRow` type comes from `db/rows.ts`.
  - `BlastLogger` (same shape as `IntentLogger`).
  - `BlastDeps { reads; repoIntel: RepoIntel; github: () => Promise<GitHubClient>; now?: () => number }`. `now` is injectable for the TTL test.
- `server/src/modules/blast-radius/constants.ts`: create.
  - `PRIOR_PRS_MAX_FILES = 10`, `PRIOR_PRS_COMMITS_PER_PATH = 10`, `PRIOR_PRS_MAX_RESULTS = 10`;
  - `PRIOR_PRS_CACHE_TTL_MS = 600_000`, `PRIOR_PRS_CACHE_MAX_ENTRIES = 100`.
- `server/src/modules/blast-radius/helpers.ts`: create.
  - `toBlastRadius`, `buildSummary`.
  - `toPriorPrs(pathPulls, ownNumber, max)`: merged-only, exclude own, dedupe by number, union `files_overlap`, sort `merged_at` desc, cap, map to `PrHistoryItem` with `notes: ''`.
  - `classifyGitHubError(err)`: by shape, like `resilience.ts:36-40`. `ConfigError` → `no_github_token`; 429, or 403 with `x-ratelimit-remaining: '0'` → `rate_limited`; else `github_failed`.
- `server/src/modules/blast-radius/service.ts`: create.
  - `BlastRadiusService { getBlast(workspaceId, prId, logger?), getPriorPrs(workspaceId, prId) }`.
  - `NotFoundError` on a missing pull.
  - `safeParse` guard.
  - A private TTL `Map` cache for prior PRs (A-08).
- `server/src/modules/blast-radius/routes.ts`: create. Two GET handlers with `IdParams`, `getContext` and one service call; `req.log` is passed to `getBlast`.
- `server/src/vendor/shared/adapters.ts`: modify. `PathPull`, `PathPulls`, `GitHubClient.listPullsTouchingPaths` (Shared, port change).
- `client/src/vendor/shared/adapters.ts`: modify. Same text (mirror).
- `server/src/adapters/github/octokit.ts`: modify. Implement `listPullsTouchingPaths` with `withRetry`/`withTimeout` and a per-call sha memo.
- `server/src/adapters/mocks.ts`: modify. `MockGitHubOptions.pathPulls?: PathPulls[]`, `MockGitHubClient.listPullsTouchingPaths` (default: two merged PRs and one unmerged, for the seeded repo's paths), plus a `pathPullsCalls` counter for the cache test.
- `server/src/platform/container.ts`: modify. Getter `blastRadiusService` with `{ reads: this.reviewRepo, repoIntel: this.repoIntel, github: () => this.github() }`. Pattern `:165-169`; lazy GitHub per onion §4.
- `server/src/modules/index.ts`: modify. Register the module *(caller-reported registry, not re-read)*.
- `server/src/db/seed.ts`: modify. Idempotent index fixture rows outside `if (!pr)` (A-11, T-015).
- `e2e/specs/seed-fixtures.md`: modify. Add the new index rows to its fixtures table (T-015).

**Flow: `GET /pulls/:id/blast`**
```mermaid
sequenceDiagram
  participant R as routes.ts
  participant S as BlastRadiusService
  participant P as reviewRepo (BlastReads)
  participant F as repoIntel facade
  participant DB as Postgres (index tables)
  R->>S: getBlast(ws, prId, req.log)
  S->>P: getPull(ws, prId) / getPrFiles(prId)
  alt pull missing
    S-->>R: throw NotFoundError (404)
  end
  S->>F: getBlastRadius(repoId, paths)
  F->>DB: index state, symbols, resolved callers (+decl_file), file_rank, file_facts, file_edges
  F-->>S: BlastResult {source, indexStatus, degraded?, reason?}
  S->>S: toBlastRadius() + safeParse(BlastRadius)
  S->>S: logger.info({prId, repoId, source, indexStatus, reason, symbols, callers}, 'blast: served from …')
  S-->>R: BlastRadius
```

**Flow: `GET /pulls/:id/prior-prs`**
```mermaid
flowchart TD
  A[getPull ws, prId] -->|undefined| NF[NotFoundError 404]
  A --> C{cache hit repoId:headSha<br/>and age < TTL?}
  C -->|yes| R[return cached PriorPrsResponse]
  C -->|no| F[getPrFiles + getRepo → RepoRef, first PRIOR_PRS_MAX_FILES paths]
  F --> G[deps.github → listPullsTouchingPaths<br/>commitsPerPath = PRIOR_PRS_COMMITS_PER_PATH]
  G -->|throws| E["classifyGitHubError → 200, empty history, degraded + reason"]
  G --> T[toPriorPrs: merged only, drop own number,<br/>dedupe, union files_overlap, sort merged_at desc, cap 10]
  T --> S[store in cache, FIFO evict over 100] --> R2[return PriorPrsResponse]
```
Worst case: 10 `listCommits` calls + ≤100 `commits/{sha}/pulls` calls on a cold cache. They are sequential in the adapter, to stay inside GitHub's secondary rate limits (see R-08). A `headSha` change (new push) busts the cache naturally.

### Frontend

**Affected files** (under `client/`; the route folder is `src/app/repos/[repoId]/pulls/[number]/`):
- `src/vendor/shared/contracts/brief.ts`: modify. Mirror; the section is byte-identical today, so copy the whole changed section.
- `src/vendor/shared/adapters.ts`: modify. Port mirror (type-only for the client).
- `src/lib/hooks/blast-radius.ts`: create.
  - `useBlastRadius(prId)` with key `["pull-blast", prId]`.
  - `usePriorPrs(prId)` with key `["pull-prior-prs", prId]`.
  - `blastRadiusKey(prId)` is exported for invalidation.
- `src/lib/hooks/index.ts`: modify. Add `export * from "./blast-radius";` after `./smart-diff`.
- `…/BlastRadiusPanel/useResyncWatch.ts`: create. UI-only hook for FR-036:
  1. On resync success, record the pre-resync `lastIndexedSha`/`updatedAt`.
  2. Call `useRepoIntelStatus(repoId, watching)`; it polls every 1500 ms only while `watching`.
  3. Stop when either value advances, or after 2 min (constant in the panel's `constants.ts`).
  4. On an advance, `queryClient.invalidateQueries({ queryKey: blastRadiusKey(prId) })`.
- `messages/en/blast.json`: modify. Add:
  - `title`, `loading`, `error`, `retry`, `topHint` ("Top {limit} callers shown");
  - `callerCount` as ICU plural `{count, plural, one {# caller} other {# callers}}`;
  - `endpoints`, `crons`, `expand`, `collapse`, `openOnGitHub`;
  - `degraded.{index_partial,index_failed,no_data,flag_off,repo_too_large}`, `resync`, `resyncing`;
  - `priorPrs.{title,empty,loading}`, `priorPrs.degraded.{no_github_token,github_failed,rate_limited}`, `graph.legend.{symbol,caller,endpoint,cron}`.
- `src/test/intl.tsx`: modify. Add `blast` to `testMessages`.
- `…/_components/OverviewTab/_components/BlastRadiusPanel/` (create): `BlastRadiusPanel.tsx` (container: hooks, loading/error/empty/degraded switch, view toggle state), `index.ts`, `styles.ts`, `constants.ts`, `BlastRadiusPanel.test.tsx`, and `_components/`:
  - `BlastSummary/`: counts row.
  - `DegradedBadge/`: badge plus resync button via `useResyncRepoIntel` (matrix).
  - `BlastTree/`: per-symbol disclosure button with `aria-expanded`, caller `file:line` links via `githubBlobUrl`, endpoint and cron chips, top-N hint.
  - `BlastGraph/`: `BlastGraph.tsx` (SVG, legend, `role="img"` + `aria-label` from `graph.ariaLabel`) and `helpers.ts` (`layoutGraph(downstream, size)` → nodes in 3 columns and cubic-bezier `d` strings), plus `helpers.test.ts`.
  Every child has `Name.tsx` + `index.ts` (+ `styles.ts`) per `client-layout` §3.
- `…/_components/OverviewTab/_components/PriorPrs/` (create): `PriorPrs.tsx`, `index.ts`, `styles.ts`, `PriorPrs.test.tsx`. It is a sibling of `BlastRadiusPanel`, so `OverviewTab` imports it via its `index.ts`. It renders a list of `#N title · author · merged_at` with overlap files, plus loading, empty and degraded text per reason (`priorPrs.degraded.{no_github_token,github_failed,rate_limited}`).
- `…/_components/OverviewTab/OverviewTab.tsx`: modify. Accept `repoId`, `repoFullName` and `headSha` props, and render `<BlastRadiusPanel prId repoId repoFullName headSha />` and `<PriorPrs prId />`.
- `src/app/repos/[repoId]/pulls/[number]/page.tsx`: modify. At `:137`, pass `repoId`, `repoFullName` (`:82`) and `headSha={pr.head_sha}` to `OverviewTab`, as `:149`/`:171` already do for other tabs.

**UI states**
- loading → `Skeleton`;
- error → `ErrorState` with `onRetry` + `retryLabel`;
- `counts.callers === 0` and not degraded → `EmptyState` `noDownstream`;
- degraded → `DegradedBadge` above the content. Data is still rendered when present.

Default view is Tree. The Graph shows the empty text `graph.empty` when no callers.

## Tasks
Kind tells which executor role fits: **source** (production code), **tests**, **docs**. Dependencies are listed per task.

1. **T-001** [shared] [source] Extend the contract and mirror it to the client.
   - Files: `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`
   - Covers: FR-001, FR-002, FR-003
   - Check: `pnpm typecheck` exits 0 in `server/` and `client/`. `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` shows no difference inside the Blast radius…PR History section (it was identical before the change).
   - Depends on: none.
2. **T-002** [backend] [source] Facade repository: `declFile` in resolved callers, plus the `getImporters` query.
   - Files: `server/src/modules/repo-intel/repository.ts`
   - Covers: FR-006, FR-009
   - Check: `pnpm typecheck` in `server/` exits 0.
   - Depends on: none.
3. **T-003** [backend] [source] Facade: reasons, per-symbol cap, decl-file filter, `viaFile`, `source`/`indexStatus`, importer-hop facts, pure helpers.
   - Files: `server/src/modules/repo-intel/types.ts`, `server/src/modules/repo-intel/service.ts`, `server/src/modules/repo-intel/helpers.ts` (create)
   - Covers: FR-004, FR-005, FR-006, FR-007, FR-008, FR-009, FR-010, FR-011
   - Check: `pnpm typecheck` in `server/` exits 0.
   - Depends on: T-002.
4. **T-004** [backend] [tests] Facade unit tests.
   - Files: `server/test/repo-intel-facade-degraded.test.ts` (modify), `server/test/repo-intel-blast.test.ts` (create)
   - Covers: FR-004, FR-005, FR-007, FR-008
   - Check:
     - The degraded test asserts the exact reason per case (flag off → `flag_off`; failed row → `index_failed`; no row → `no_data`; partial → `index_partial` with data).
     - The blast test asserts a 25/3 per-symbol cap and no caller with `file === viaFile`.
     - `pnpm exec vitest run repo-intel` exits 0.
   - Depends on: T-003.
5. **T-020** [shared] [source] GitHub port method + octokit adapter + mock.
   - Files: `server/src/vendor/shared/adapters.ts`, `client/src/vendor/shared/adapters.ts`, `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts`
   - Covers: FR-047, FR-023 (data source)
   - Check:
     - `pnpm typecheck` exits 0 in `server/` and `client/`.
     - Every other `GitHubClient` implementation compiles: `grep -rn "implements GitHubClient" server/src` lists only `octokit.ts` and `mocks.ts`.
     - Octokit method names are checked against the installed `@octokit/*` types (`repos.listCommits`, `repos.listPullRequestsAssociatedWithCommit`).
   - Depends on: none.
6. **T-005** [backend] [source] Blast module: types, constants, helpers (`toBlastRadius`, `buildSummary`, `toPriorPrs`, `classifyGitHubError`).
   - Files: `server/src/modules/blast-radius/types.ts`, `server/src/modules/blast-radius/constants.ts`, `server/src/modules/blast-radius/helpers.ts`
   - Covers: FR-013, FR-014, FR-015, FR-016, FR-017, FR-018, FR-024, FR-025
   - Check: `pnpm typecheck` exits 0.
   - Depends on: T-001, T-003 (types), T-020 (`PathPulls`).
7. **T-006** [backend] [source] Blast service (incl. the prior-PR TTL cache), routes, Container getter and registration.
   - Files: `server/src/modules/blast-radius/service.ts`, `server/src/modules/blast-radius/routes.ts`, `server/src/platform/container.ts`, `server/src/modules/index.ts`
   - Covers: FR-012, FR-019, FR-020, FR-021, FR-022, FR-023, FR-026, FR-046
   - Check:
     - `pnpm typecheck` exits 0.
     - The `onion-architecture` §7 greps show no new hits in `src/modules/blast-radius/routes.ts`.
     - The service has no `new OctokitGitHubClient` and no `adapters/` import.
   - Depends on: T-005, T-020.
8. **T-007** [backend] [tests] Mapping, prior-PR helper and cache unit tests.
   - Files: `server/test/blast-radius-mapping.test.ts`, `server/test/blast-radius-prior-prs.test.ts` (create)
   - Covers: FR-013…FR-018, FR-023, FR-024, FR-025, FR-026, FR-046
   - Check:
     - Flat callers → grouped downstream (endpoints and crons separated, deduplicated, rank order, counts, summary).
     - Missing `factsByFile` → empty chips.
     - `toPriorPrs`:
       - drops unmerged PRs and the own PR;
       - merges one PR reached from 2 paths into one item with 2 `files_overlap`;
       - sorts by `merged_at` desc;
       - caps at 10.
     - `classifyGitHubError` maps `ConfigError` / 429 / 403+remaining 0 / 500 to `no_github_token` / `rate_limited` / `rate_limited` / `github_failed`.
     - Service with `MockGitHubClient` and an injected `now`:
       - a second call within the TTL makes 0 port calls;
       - after the TTL, or with a new `headSha`, it makes 1 call;
       - a degraded result is not cached.
     - `pnpm exec vitest run blast-radius` exits 0.
   - Depends on: T-006.
9. **T-008** [backend] [tests] Route integration test.
   - Files: `server/test/blast-radius.it.test.ts` (create)
   - Covers: FR-012, FR-019, FR-020, FR-021, FR-022, FR-023, FR-026, SC-001, SC-006, SC-012
   - Check:
     - With a `ContainerOverrides.repoIntel` mock: 200 and the body passes `BlastRadius.safeParse`.
     - Unknown id → 404 `not_found`.
     - A mock returning a broken shape → 500 `internal_error`.
     - `degraded`/`reason` pass through.
     - The MockLLMProvider records zero calls.
     - Prior PRs with a `MockGitHubClient` override → 200 with the expected merged items. With `vi.spyOn(app.container, 'github').mockRejectedValue(new ConfigError('GITHUB_TOKEN is not configured'))` → 200 degraded `no_github_token`. The getter closure `() => this.github()` resolves at call time, so the spy reaches it; `container.ts:204-212` would otherwise trip the test-mode real-adapter guard at `:207`. With a mock throwing `{status: 429}` → 200 degraded `rate_limited`.
     - `pnpm exec vitest run blast-radius.it` exits 0 with Docker.
   - Depends on: T-006.
10. **T-009** [shared] [tests] Contract test for the additive fields and legacy parse.
   - Files: `server/test/contracts.test.ts`
   - Covers: FR-001, FR-003
   - Check: legacy `BlastRadius` (as at `:76-92`) and the extended object both parse. `PrBrief` with legacy blast parses.
   - Depends on: T-001.
11. **T-010** [backend] [docs] Document the routes, the reasons, the log line and the prior-PR GitHub cost/cache.
    - Files: `server/src/modules/repo-intel/README.md`, `server/README.md` (API map)
    - Covers: FR-012, FR-021, FR-023
    - Check: both files mention `GET /pulls/:id/blast` and `GET /pulls/:id/prior-prs`.
    - Depends on: T-006.
12. **T-011** [frontend] [source] Hooks and messages.
    - Files: `client/src/lib/hooks/blast-radius.ts` (create), `client/src/lib/hooks/index.ts`, `client/messages/en/blast.json`, `client/src/test/intl.tsx`
    - Covers: FR-036, FR-041
    - Check: `pnpm typecheck` in `client/` exits 0.
    - Depends on: T-001.
13. **T-012** [frontend] [source] BlastRadiusPanel (Summary, DegradedBadge, Tree, `useResyncWatch`) and the sibling PriorPrs, wired into OverviewTab and the page.
    - Files:
      - `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`
      - `…/_components/OverviewTab/OverviewTab.tsx`
      - `…/OverviewTab/_components/BlastRadiusPanel/**`: `BlastRadiusPanel.tsx`, `index.ts`, `styles.ts`, `constants.ts`, `useResyncWatch.ts`, `_components/{BlastSummary,DegradedBadge,BlastTree}/{Name.tsx,index.ts,styles.ts}`
      - `…/OverviewTab/_components/PriorPrs/{PriorPrs.tsx,index.ts,styles.ts}`
    - Covers: FR-027…FR-037, FR-039, FR-040, FR-041
    - Check: `pnpm typecheck` exits 0. No literal `20` in `BlastRadiusPanel/**` (`grep -rn "\b20\b"` finds no hit).
    - Depends on: T-011.
14. **T-013** [frontend] [source] BlastGraph (SVG, 3 columns, bezier edges, legend) and the Tree/Graph toggle.
    - Files: `…/BlastRadiusPanel/_components/BlastGraph/{BlastGraph.tsx,helpers.ts,index.ts,styles.ts}`, `…/BlastRadiusPanel/BlastRadiusPanel.tsx`
    - Covers: FR-038
    - Check: `pnpm typecheck` exits 0.
    - Depends on: T-012. Not `[P]` with T-012: it shares `BlastRadiusPanel.tsx`.
15. **T-014** [frontend] [tests] Client component and helper tests.
    - Files:
      - `…/BlastRadiusPanel/BlastRadiusPanel.test.tsx`
      - `…/BlastRadiusPanel/_components/BlastTree/BlastTree.test.tsx`
      - `…/BlastRadiusPanel/_components/DegradedBadge/DegradedBadge.test.tsx`
      - `…/BlastRadiusPanel/_components/BlastGraph/helpers.test.ts`
      - `…/OverviewTab/_components/PriorPrs/PriorPrs.test.tsx`
    - Covers: FR-028…FR-041, SC-007, SC-008
    - Check: `pnpm test` in `client/` exits 0. Select with the substring `pnpm exec vitest run BlastRadius` (root INSIGHTS:19).
    - Depends on: T-013.
16. **T-015** [backend] [source] Deterministic index fixture rows for the seeded repo/PR, seeded idempotently outside `if (!pr)` (`seed.ts:99-176`, A-11).
    - Rows:
      - `repo_index_state` `full` with a non-empty `last_indexed_sha`;
      - `symbols` for a helper declared in one of the PR's `pr_files`;
      - `references` from 2 caller files with `decl_file` = that file, plus 1 same-file reference to prove FR-008;
      - `file_rank` for both callers;
      - `file_facts`: one endpoint on caller 1, one cron on caller 2;
      - `file_edges`: a routes file importing caller 2 with an endpoint fact, to prove the FR-006 hop.

      The seeded repo keeps `clonePath: null`.
    - Files: `server/src/db/seed.ts`, `e2e/specs/seed-fixtures.md` (fixtures table)
    - Covers: FR-045
    - Check:
      - Running `pnpm db:seed` twice exits 0 both times.
      - `GET /pulls/<seeded id>/blast` returns `counts.callers ≥ 2`, `counts.endpoints ≥ 1`, `counts.crons ≥ 1`, and no caller in the declaring file.
    - Depends on: T-006.
17. **T-016** [backend] [source] MCP tool: route allow-list, local response schema, handler, output schema, description.
    - Files: `mcp/src/api.ts`, `mcp/src/tools.ts`, `mcp/src/tool-schemas.ts`
    - Covers: FR-042, FR-043, FR-044
    - Check: `npm run typecheck` in `mcp/` exits 0.
    - Depends on: T-001 shapes only (no file overlap with T-011…T-015).
18. **T-017** [backend] [tests] MCP tests, replacing the stub test.
    - Files: `mcp/test/tools.test.ts`
    - Covers: FR-042, FR-043, FR-044, SC-009
    - Check:
      - The fake `fetch` serves `/pulls/:id/blast`, and the result's `structuredContent` equals the body.
      - Unknown PR → `isError`.
      - Annotations have `readOnlyHint: true`.
      - `npm test` in `mcp/` exits 0.
    - Depends on: T-016.
19. **T-018** [frontend] [tests] e2e flow 11.
    - Files: `e2e/flows/11-blast-radius.flow.json` (create), `e2e/specs/coverage.md`
    - Covers: FR-045, FR-027, FR-028, FR-029, FR-031, FR-032, FR-039, SC-010
    - Check: `./scripts/e2e.sh` passes. The flow:
      - opens the seeded PR Overview;
      - asserts the block title, ≥2 caller links, ≥1 endpoint chip and ≥1 cron chip;
      - toggles Graph;
      - asserts the "Prior PRs" section title is present. Its content is not asserted (A-10, OQ-08/OQ-09).
    - Depends on: T-012, T-013, T-015.
20. **T-019** [docs] Update the MCP docs and spec, client page spec and module gotchas.
    - Files:
      - `mcp/docs/tools.md` (replace the homework note at `:79`)
      - `mcp/specs/mcp-server.md` (mark FR-026 done, resolve `:151`)
      - `mcp/CLAUDE.md` (remove the stub gotcha)
      - `client/specs/pages.md` (Overview tab: blast + prior PRs states)
    - Covers: FR-042, FR-027
    - Check: `grep -n "stub" mcp/CLAUDE.md` has no `get_blast_radius` hit.
    - Depends on: T-016, T-012.

## Test plan
Per `TESTING.md`: one happy path plus the edge that matters per seam.

### Backend
- **server-unit** `server/test/repo-intel-facade-degraded.test.ts` (FR-004, FR-005)
  - Happy: partial index → data + `index_partial`.
  - Edges: flag off → `flag_off`; failed row → `index_failed`; no row → `no_data`.
- **server-unit** `server/test/repo-intel-blast.test.ts` (FR-007, FR-008, FR-009)
  - Persistent path with a stubbed repository (pattern `repo-intel-facade-degraded.test.ts:33-39`).
  - 25 callers of A and 3 of B → 20 / 3.
  - A reference from the declaring file is excluded.
  - Two same-name symbols in two files stay separate.
- **server-unit** `server/test/blast-radius-mapping.test.ts` (FR-013…FR-018): flat callers → grouped downstream (the P2 "unit test for mapping"). Edge: `factsByFile` absent.
- **server-unit** `server/test/blast-radius-prior-prs.test.ts` (FR-023…FR-026, FR-046)
  - `toPriorPrs`: merged-only, own-PR exclusion, dedupe with overlap union, sort, cap.
  - `classifyGitHubError`: reason table.
  - Service TTL cache with `MockGitHubClient` + injected `now`: hit / expiry / new `headSha` / degraded not cached.
- Not unit-tested: `OctokitGitHubClient.listPullsTouchingPaths`. Like the other octokit methods it would need network or deep octokit stubs; it is exercised manually in the demo (step 6).
- **server-unit** `server/test/contracts.test.ts` (FR-001, FR-003): legacy and extended parse.
- **server-integration** `server/test/blast-radius.it.test.ts` (FR-012, FR-019…FR-022, FR-026)
  - Happy: 200 + `safeParse`.
  - Edges: 404 unknown; broken mock shape → 500.
  - Prior PRs: `MockGitHubClient` happy path; `ConfigError` → `no_github_token`; 429 → `rate_limited`. Each is 200.
- Not tested:
  - The log line wording beyond one assert on `source` (SC-012 is checked manually in the demo).
  - The importer-hop SQL beyond the e2e fixture, as it is exercised by T-015 + flow 11.

### Frontend
- `BlastRadiusPanel.test.tsx`: loading skeleton; error with a translated retry; empty state when 0 callers (FR-033); the summary counts (FR-028).
- `BlastTree.test.tsx`: caller link `href` equals the `githubBlobUrl` output with the head SHA (FR-030); separate cron chips (FR-032); `aria-expanded` toggles (FR-037); the top-N hint uses `limits` (FR-040).
- `DegradedBadge.test.tsx`: the matrix; `index_partial` shows resync, `flag_off` does not (FR-034, FR-035).
- `BlastGraph/helpers.test.ts`: 3 columns, one edge per symbol→caller and caller→endpoint, `d` starts with `M` and contains `C` (FR-038).
- `PriorPrs.test.tsx`: list, empty, and degraded text per reason (FR-039).
- `BlastRadiusPanel.test.tsx` also covers resync-watch (FR-036): after a resync, a mocked index-state response with a new `updatedAt` triggers one more blast fetch.
- Not tested: SVG pixel layout. It is covered visually by the demo.

### MCP
- `mcp/test/tools.test.ts`: happy (`structuredContent` = fake body), unknown PR → `isError`, annotations.

### e2e
- `e2e/flows/11-blast-radius.flow.json`: the seeded PR's Overview shows the block, ≥2 caller links, ≥1 endpoint chip and ≥1 cron chip, and Graph toggles. The Prior PRs section title is present, but its content is not asserted (A-10). No resync click: it would enqueue a job against a repo with `clonePath: null`.

## Risks
- **R-01** The inner join on `file_rank` drops callers in unranked files (`repository.ts:517-523`). Likelihood medium, impact: missing callers on `partial` indexes. Mitigation: none in this task. The `index_partial` badge tells the user; noted for a follow-up (left join, rank 0).
- **R-02** Same-file references may carry `decl_file`, which would make the declaring file appear as a caller. Likelihood medium. Mitigation: FR-008 filter + test.
- **R-03** Importer-hop attribution over-reports endpoints: any route importing a caller file is shown. Likelihood medium, impact on reviewer trust. Mitigation: hop count capped by `BFS_DEPTH`; the copy says "may depend".
- **R-04** The new `GitHubClient` method breaks any other implementer of the port. Likelihood low: the grep shows only `octokit.ts:29` and `mocks.ts:138`. Impact: typecheck failure. Mitigation: T-020 updates both and checks with `grep "implements GitHubClient"`.
- **R-05** The contract mirror drifts in future edits. The Blast/PrHistory section is identical today (caller-verified diff), and the client `adapters.ts` copy may differ elsewhere. Likelihood low for this section. Mitigation: T-001/T-020 copy the whole changed section or interface and check it with `diff`.
- **R-08** GitHub rate limits: a cold prior-PR load costs up to 10 + 100 REST calls. Likelihood medium on large PRs; impact: `rate_limited`, which also slows other GitHub features (PR sync). Mitigation:
  - the caps (FR-025);
  - the per-call sha memo;
  - the `(repoId, headSha)` TTL cache (FR-046);
  - sequential calls;
  - degraded 200 instead of an error.
- **R-09** `commits?path=` lists only default-branch history, so PRs merged into other branches are missed. Likelihood low for this fork. Mitigation: documented in T-010; acceptable for the "prior PRs" hint.
- **R-10** e2e cannot assert prior-PR content (no token or mock switch). Likelihood certain. Impact: P3 prior PRs is covered only by unit/it tests and the demo. Mitigation: OQ-08.
- **R-06** A demo PR on the fork may index as `partial` (parse errors) and show the badge. Likelihood low. Mitigation: that is a feature to show in the demo; resync after merging fixes.
- **R-07** A large `changed_symbols` list (type-only files) makes the tree long. Likelihood medium. Mitigation: symbols are sorted by rank, and zero-caller symbols are collapsed by default.

## Deviations
| Convention | Where | Why it is broken |
|------------|-------|------------------|
| Template areas are Shared/Backend/Frontend only | Requirements: `### MCP`, `### e2e + demo` | The task spans 4 packages. MCP and e2e are separated so each executor gets its slice. Tasks still use the `[backend]`/`[frontend]` tags (MCP is tagged backend). |
| `RepoIntelService` takes the whole Container (onion rule 8) | `server/src/modules/repo-intel/service.ts:104-106` | This is an existing service that is only edited, not created. The new `BlastRadiusService` uses narrow deps. |

### Post-plan changes (2026-12-01, user decisions during implementation)
- **Per-caller facts.** `BlastCaller` gained optional `endpoints?`/`crons?` (additive, both `brief.ts` copies + MCP schemas), filled by `toBlastRadius` from `factsByFile[caller.file]`, keys omitted when empty. Reason: with only symbol-level `endpoints_affected`, the graph had to link every endpoint to every caller of a symbol. `layoutGraph` now draws caller→endpoint edges only from callers that carry the label; legacy responses fall back to the old rule.
- **Test files excluded from the map.** `TEST_FILE_PATTERNS` (`server/src/modules/repo-intel/constants.ts`) + `isTestFile` (`helpers.ts`): `getBlastRadius` drops changed symbols and callers in test files on both paths before the per-symbol cap, and ignores test files as importer-hop sources. Reason: on the real fork, `*.test.ts` / `*.it.test.ts` showed up as callers and endpoint sources.
- **T-010 target moved** from `server/README.md` / `repo-intel/README.md` to `server/docs/` (the `doc-writer` agent does not edit READMEs).
- **Fork index found stale.** The fork's `references` table was empty although `stats.referencesWritten` was 6830 (index from 2026-11-20); a `POST /repos/:id/resync` rebuilt it (14820 rows). Root cause not found — see root/server INSIGHTS Open Questions.
- **Demo helper:** `getContext` in `server/src/modules/_shared/context.ts` — referenced from 11 files with endpoint facts (every `routes.ts`).

## Appendix: demo video script (1–3 min)
1. **Setup, off camera.** The DevDigest fork is imported and indexed (`GET /repos/:id/index-state` shows `full`). Open a test PR that changes a shared server helper called by several Fastify routes, e.g. a function in `server/src/modules/_shared/` used by route handlers. Pick the helper once the index is built, so the map shows ≥2 callers.
2. Open the PR page → Overview. Point at the **Blast radius** summary row (N symbols / callers / endpoints / crons). P1: block, summary.
3. Expand the changed helper. Show its callers as `file:line`, the endpoint chips under them, and crons as separate chips. P1/P3.
4. Click a caller `file:line`. GitHub opens at that exact line on the head SHA. P1: githubBlobUrl.
5. Toggle **Graph**: 3 columns, bezier edges, legend. Toggle back to Tree and collapse a node. P3.
6. Scroll to **Prior PRs touching these files**: merged PRs from GitHub with overlap files. This needs `GITHUB_TOKEN` configured. P3.
7. Show the terminal: the API log line `blast: served from persistent index` with `indexStatus: full`, and no indexer lines. P2.
8. Show the degraded path. Stop the API, set `REPO_INTEL_ENABLED=false`, restart and reload: the `flag_off` badge, no resync. Or, on a repo with a partial index, show the `index_partial` badge, click **Resync**, and the block refetches. P1/P3.
9. Show a PR whose changed file has no callers: the empty-state text. P1.
10. In Claude Code with devdigest-mcp, ask for "blast radius of <repo> PR #N": `get_blast_radius` returns the same counts as the UI. Ask for an unknown PR number: the useful error. P1/P2.
