# `@devdigest/api` — architecture

How the server is wired and why. Behaviour that must stay true lives in [../specs/](../specs/); env vars, API map and run commands live in [../README.md](../README.md). Paths are relative to `server/src/`; `path:line` refs are for the working tree at time of writing.

## Boot sequence

`server.ts` → `loadConfig()` → `buildApp({ config })` → `app.listen({ port: apiPort, host: apiHost })` (`server.ts:29`, host defaults to `127.0.0.1`, `platform/config.ts:35`). `buildApp` (`app.ts:43`) does, in order:

1. create Fastify with a 1 MiB body cap (`app.ts:51`) and install the zod validator/serializer compilers (`app.ts:66-67`);
2. `new Container(config, db, overrides)` and `app.decorate('container', …)` (`app.ts:69-70`);
3. **await** `ReviewService.reapStaleRuns()` — before any request is accepted (`app.ts:83`) — then `evalsService.reapStaleRuns()` in its own `try/catch` (`app.ts:89-94`), so one failing reaper does not skip the other;
4. `onRequest` host/origin guard (`app.ts:100`), then helmet, cors, SSE plugin, rate-limit (`app.ts:111-118`);
5. `/health`, `/health/ready` (`app.ts:122,126`), the error handler (`app.ts:138`);
6. register every plugin in `modules` (`app.ts:197`, registry `modules/index.ts:24`).

Everything the modules need arrives through `app.container`; there are no module-level singletons except `runBus` (see below).

## DI composition root

`platform/container.ts` is the only place that decides which concrete adapter is used. One `Container` per app instance (`container.ts:56`).

```mermaid
flowchart LR
  T["tests: buildApp({ overrides })"] --> CO["ContainerOverrides<br/>container.ts:40"]
  CO --> C["Container"]
  ENV["AppConfig + SecretsProvider"] --> C
  C -->|"getter, lazily built, cached"| AD["adapters/*<br/>(real impl)"]
  C -. "override present → returned first" .-> MK["adapters/mocks.ts"]
  C --> SV["services / routes<br/>(depend on @devdigest/shared interfaces)"]
```

- **Override-first resolution.** Every adapter accessor checks `this.overrides.<x>` before building the real one (`git` `:89`, `codeIndex` `:105`, `repoIntel` `:116`, `depgraph` `:123`, `tokenizer` `:130`, `github()` `:155`, `llm(id)` `:165`, `embedder()` `:217`). `secrets` and `auth` are resolved eagerly in the constructor (`:83-84`).
- **Lazy + cached.** Real adapters are built on first use and memoised (`_git ??=`, `llmCache`). `invalidateSecretCaches()` (`:236`) drops LLM/GitHub/embedder caches after a key changes in Settings.
- **Missing key ⇒ `ConfigError` at use time, not at boot.** `buildLlm` (`:192`) and `github()` throw `ConfigError` (500, `config_error`) when the secret is absent; the server boots with no keys.
- **Candidate-key variants** `llmWithKey` (`:181`) and `githubWithToken` (`:188`) build uncached clients for "Test connection" so a typo never overwrites a working key.
- **Cross-module repositories** (`agentsRepo` `:97`, `reviewRepo` `:101`) are constructed here so modules do not import each other's `repository.ts`.
- **Cost attribution**: `priceBook` (`:142`) wraps live OpenRouter prices with the static `estimateCost` table; the OpenRouter provider receives `priceBook.estimate` as its cost hook (`:207-210`), OpenAI/Anthropic use the static table directly (`adapters/llm/openai.ts:84`, `anthropic.ts:85`).
- **Embeddings are config-gated**: `embedder()` throws `ConfigError` before touching OpenAI when `EMBEDDINGS_ENABLED` is not `true` (`:223`).
- **Two getters for PR intent.** `intent` (`container.ts:147`) returns `overrides.intent ?? this.intentService`; it is the `IntentResolver` the review executor calls, so a test can inject a fake. `intentService` (`:152`) is the real `IntentService`, built lazily and cached in `_intent` with narrow deps (`IntentRepository`, lazy `github()`, `git`, `llm(provider)`, `resolveFeatureModel(workspaceId, 'review_intent')`), and the intent routes always use it. Caveat: with `overrides.intent` set, the executor and the routes talk to different objects, so the in-flight map that dedupes a review and a "derive" click (below) is not shared in that setup.
- **`evalsService`** (`container.ts:269`) is the agent-evals service: built lazily and cached in `_evals`, with narrow deps (`EvalsRepository`, `reviewRepo` as the `EvalReviewReads` port, and an `llm` function that resolves the provider at use time, so a missing key fails one trial, not the start of a run). Behaviour: [../specs/agent-evals.md](../specs/agent-evals.md).
- **No real network adapter under `NODE_ENV=test`.** `assertNoRealAdapterInTest` (`:252`) is called before `github()` and `llm(id)` build a real client from the developer's secrets (`:199`, `:221`) and throws `ConfigError` when `config.nodeEnv === 'test'`. A test that reaches GitHub or an LLM must inject a mock through `ContainerOverrides`; otherwise a machine with keys and CI (no keys) would behave differently. Covered by `test/container-test-guard.test.ts`.

## Ports and adapters

Port interfaces live in `vendor/shared/adapters.ts` (`LLMProvider` `:82`, `Embedder` `:91`, `GitHubClient` `:143`, `GitClient` `:205`, `CodeIndex` `:250`, `AuthProvider` `:268`, `SecretsProvider` `:281`). Services type against these, never against `adapters/*`.

| Port | Real adapter | Mock (`adapters/mocks.ts`) |
|------|--------------|----------------------------|
| `LLMProvider` | `llm/openai.ts`, `llm/anthropic.ts`, `OpenRouterProvider` from `reviewer-core` | `MockLLMProvider` `:58` — returns a caller fixture, validated against the request schema; fixed 100/50 tokens and `costUsd: 0.001` |
| `GitHubClient` | `github/octokit.ts` | `MockGitHubClient` `:130` |
| `GitClient` | `git/simple-git.ts` (`showFile` reads `<ref>:<path>` via `git show` after `assertShowFileArgs`) | `MockGitClient` `:254` |
| `CodeIndex` | `codeindex/ripgrep.ts` | `MockCodeIndex` `:299` |
| `Embedder` | `embedder/openai.ts` | `MockEmbedder` `:114` |
| `AuthProvider` | `auth/local.ts` (`LocalNoAuthProvider`, seeded user + `default` workspace) | `MockAuthProvider` `:312` |
| `SecretsProvider` | `secrets/local.ts` (`~/.devdigest/secrets.json`, env fallback) | `MockSecretsProvider` `:325` |

`DepGraph`, `Tokenizer`, `RemoteFetcher` (port in `modules/skills/types.ts`; adapter `adapters/http/index.ts`: https fetch for skill import whose socket `lookup` refuses private/loopback/link-local addresses, so the checked address is the connected one; mock `MockRemoteFetcher`) and `RepoIntel` are server-local ports (not in `@devdigest/shared`); `ContainerOverrides` exposes them too (`container.ts:49-53`).

`GitClient.showFile(repo, ref, path)` (`vendor/shared/adapters.ts`) reads a file as of a ref without touching the working tree. Both the real adapter and the mock call `assertShowFileArgs` (`adapters/git/show-file-guard.ts`) first, so invalid input is rejected before any git process starts: `ref` must be a 7–40 char hex sha or `pr-<digits>` (the local ref `fetchPullHead` creates); `path` must be non-empty, relative, and free of a NUL byte, a leading `-`, a drive prefix and any `..` segment. Covered by `test/git-adapter-safety.test.ts`. `getContext()` (`modules/_shared/context.ts:14`) resolves `{ workspaceId, userId }` through `AuthProvider`; every route calls it so workspace scoping is never skipped (see the scoping gaps in [../specs/review-flow.md](../specs/review-flow.md#workspace-scoping)).

Contract ownership across packages: root [CLAUDE.md](../../CLAUDE.md) Gotchas.

## Module layering

```
modules/<name>/routes.ts      Fastify plugin; zod `schema`; getContext(); delegates
        └─ service.ts         business logic; orchestrates, owns no SQL
             └─ repository.ts typed Drizzle queries; the only layer touching the DB
helpers.ts / constants.ts     pure functions / literals (no DB, no `this`)
```

Rules visible in code:

- Routes call `app.withTypeProvider<ZodTypeProvider>()` and put contracts on `schema.params/body`, so the handler gets parsed input (`modules/reviews/routes.ts:20`).
- **Exception A — routes-only modules**: listed in [../CLAUDE.md](../CLAUDE.md) Gotchas (e.g. `modules/pulls/routes.ts:28`).
- **Exception B — repository split**: `reviews/repository.ts` is a thin class composing per-aggregate query files in `reviews/repository/{review,run,pull}.repo.ts`.
- **Exception C — executor**: `reviews/service.ts` keeps the public surface; background execution lives in `reviews/run-executor.ts` (`ReviewRunExecutor`).
- **`modules/intent/`** follows the plain layering: `routes.ts` (`GET /pulls/:id/intent`, `POST /pulls/:id/intent/derive` rate-limited to 10/min, `PUT /pulls/:id/intent`) → `service.ts` (`IntentService`) → `repository.ts` (`IntentRepository`, the only Drizzle in the module: `pr_intent` plus the `kind='intent'` `agent_runs` rows). `helpers.ts` holds the pure parts (reference extraction, confidence, input hash, prompt rendering), `constants.ts` the caps. `IntentService` takes a narrow deps object, not the `Container`. The reviews module reaches it only through the `IntentResolver` port (`intent/types.ts`) via `container.intent`. `pr_intent` queries moved out of `reviews/repository`.
- **`modules/blast-radius/`** is a routes → service module with no repository of its own: `BlastRadiusService` (`blast-radius/service.ts`) reads the PR, repo and PR files through the narrow `BlastReads` port (satisfied by `container.reviewRepo`, wired in `container.blastRadiusService`, `platform/container.ts`), the index through `RepoIntel`, and GitHub through a lazy `github()` factory. Details: [Blast radius](#blast-radius).
- **`modules/brief/`** (PR Brief) follows the plain layering: `routes.ts` (`GET /pulls/:id/brief`, `POST /pulls/:id/brief` rate-limited to 10/min, no body) → `service.ts` (`BriefService`) → `repository.ts` (`BriefRepository`, the only Drizzle in the module: `pr_brief` plus the `kind='brief'` `agent_runs` rows). `helpers.ts` holds the pure parts (prompt building under the token budget, ref sanitising, staleness), `constants.ts` the caps. Details: [PR Brief](#pr-brief).
- **`modules/evals/`** follows the plain layering plus an executor (like Exception C): `routes.ts` → `service.ts` (`EvalsService`) → `repository.ts` (`EvalsRepository`, the only Drizzle in the module: `eval_cases`, `eval_runs`, `eval_run_results`, and the agent/skill reads that must share a transaction with a run). `run-executor.ts` (`EvalRunExecutor`) runs a stored run in the background; `scorer.ts`, `comparison.ts`, `diff.ts`, `fingerprint.ts`, `helpers.ts` are pure. It calls `reviewer-core` directly and writes neither `agent_runs` nor `reviews`.
- `reviews/service.ts:34` builds its own `ReviewRepository` instead of `container.reviewRepo`; both are stateless over the same `db`.
- Registration is static (`modules/index.ts`) so the same path works under tsx, a bundler and vitest. Job-handler registration happens as a side effect of plugin load: `reposRoutes` calls `registerCloneJobHandler()` (`repos/routes.ts:24`), `repoIntelRoutes` calls `registerIndexJobHandlers()` (`repo-intel/routes.ts:30`, `repo-intel/service.ts:172`).

## Jobs: `JobRunner` (p-queue + `jobs` table)

`platform/jobs.ts`. Used for **clone, index, refresh, resync** — not for reviews (see next section).

```mermaid
sequenceDiagram
  participant S as service
  participant J as JobRunner
  participant DB as jobs table
  participant Q as p-queue (concurrency 3)
  S->>J: enqueue(workspaceId, kind, payload)
  J->>DB: INSERT status=queued
  J->>Q: add(task)
  J-->>S: { id, done }
  Q->>DB: UPDATE status=running, started_at
  Q->>Q: withRetry(withTimeout(handler))
  alt ok
    Q->>DB: UPDATE status=done, finished_at
  else final failure
    Q->>DB: UPDATE status=failed, error
  end
```

- Defaults: concurrency 3, timeout 120 s, 2 retries (`jobs.ts:40-42`); `enqueue(…, { retries, timeoutMs })` overrides them per job (the conventions scan uses `retries: 0` so a failed LLM call is not paid for three times). Backoff is exponential from 250 ms capped at 8 s with jitter (`resilience.ts:46`).
- `enqueue` rejects with a plain `Error` (not `AppError`) when no handler is registered for `kind` (`jobs.ts:51`); callers that treat the follow-up as best-effort wrap it in `try/catch` (`repos/service.ts:69-79`, `repo-intel/routes.ts:52-60`).
- Retry only fires for HTTP 429/≥500 or `ECONNRESET`/`ETIMEDOUT`/`ENOTFOUND` (`resilience.ts:35`); a `TimeoutError` is not retried. `withTimeout` rejects but does not cancel the handler.
- The `jobs` table is a log/mirror, not a durable queue: queued/running rows left by a crash are never re-run or reaped. The only reader is the conventions module, which shows the latest `conventions.scan` row as the scan state and treats a left-behind row as `interrupted` by age (`modules/conventions/helpers.ts` `isStaleJob`). Payloads are persisted, so handlers must not trust them — `runCloneJob` rebuilds the clone URL from `owner/name` (`repos/service.ts:49-56`).
- Jobs chain by enqueueing, not calling: clone → `INDEX_JOB_KIND` (`repos/service.ts:69`); refresh enqueues clone + `REFRESH_JOB_KIND` (`:115-138`). Indexing internals: [../src/modules/repo-intel/README.md](../src/modules/repo-intel/README.md).

## Review runs are not jobs

`POST /pulls/:id/review` creates `agent_runs` rows, returns their ids, then starts `ReviewRunExecutor.executeRuns` fire-and-forget with `void …catch(log)` (`reviews/service.ts:133`). There is no queue, no timeout, no retry and no `jobs` row. Run state is `agent_runs.status`; liveness is the in-process `RunBus`. Full lifecycle: [../specs/review-flow.md](../specs/review-flow.md).

Eval runs are not jobs either. `POST /agents/:id/eval-runs` stores an `eval_runs` row and starts `EvalRunExecutor.execute` fire-and-forget (`modules/evals/service.ts` `startRun`); the run's state is its `status` column, there is no `jobs` row, and `RunBus` is not used (the client polls). A **second reaper** marks every `running` eval run, set or single, as `failed` with an `Interrupted: …` error on boot (`evals/repository.ts` `reapStaleRuns`), under the same single-instance assumption as the review reaper. Lifecycle: [../specs/agent-evals.md](../specs/agent-evals.md).

### PR intent inside a run

`executeRuns` loads the diff once for all queued agents, then calls `container.intent.resolveForReview(...)` **once** (`reviews/run-executor.ts:109`) and passes `resolvedIntent?.promptText` to each `runOneAgent` (`:133`), which sets `ReviewInput.intent` only when present. `resolveForReview` never throws: a failed derivation (no key, model or schema error) is written to the run log and the review continues without an intent section (`intent/service.ts:143-187`).

```mermaid
flowchart TD
  A["executeRuns: load diff once"] --> B["intent.resolveForReview"]
  B --> C{"stored intent source = user?"}
  C -->|yes| U["use it, even if head moved"]
  C -->|no| D["dedupe by prId, compute"]
  D --> E{"head_sha and input_hash match?"}
  E -->|yes| H["cache hit, no LLM call"]
  E -->|no| L["classifier call: agent_runs kind=intent, upsert pr_intent"]
  U --> P["promptText to every agent run"]
  H --> P
  L --> P
```

- The classifier call is recorded as an `agent_runs` row with `kind='intent'` and `agent_id` null (`intent/repository.ts` `createIntentRun`). `agent_runs.kind` is `'review' | 'intent' | 'brief'`, default `review` (`db/schema/runs.ts`); the PR Brief call uses `kind='brief'` the same way (see [PR Brief](#pr-brief)).
- The run list and the active-run lookup of a PR filter on `kind = 'review'` (`reviews/repository/run.repo.ts:28`, `:54`), so intent runs never appear as agent runs.
- The PR-list `cost_usd` sums every `done` `agent_runs` row of the PR with a non-null cost and has no `kind` filter (`pulls/repository.ts` `localRunCosts`; CI runs are left out by `source = 'local'`), so intent and brief cost is counted there.
- `IntentService.inflight` (a per-PR map of promises) lets a review and a "derive" click on the same PR share one derivation (`intent/service.ts:192`).
- Stored in `pr_intent` (migration `db/migrations/0016_wild_taskmaster.sql`, schema `db/schema/reviews.ts`): `intent_class`, `rationale`, `confidence`, `sources` (jsonb), `source` (`model` | `user`), `head_sha`, `input_hash`, `provider`, `model`, `run_id` (no FK), `updated_at`; the same migration adds `agent_runs.kind`. The cache key is `(head_sha, input_hash)` (`intent/service.ts:267-274`); `inputHash` covers capped title, description, branch, commits, issues, docs and provider/model, not changed paths or diff stats (`intent/helpers.ts:299`).

## SSE run bus

`platform/sse.ts` — a process-global `runBus` singleton (`:103`) that `Container` exposes as `container.runBus` (`container.ts:85`). Single-process only, like the reaper.

- Per run it holds: an `EventEmitter`, an append-only event buffer, a `seq` counter, and `completed` / `cancelled` sets.
- `publish` assigns `seq = prev + 1`, stamps `t` as local `HH:MM:SS`, buffers and emits (`:51-59`).
- `subscribe` **replays the buffer first**, then attaches the live listener (`:63-67`); `onDone` fires immediately for an already-completed run so late subscribers end instead of hanging (`:90-98`).
- `GET /runs/:id/events` bridges the bus to an async generator for `fastify-sse-v2`; each frame is `{ id: String(seq), event: kind, data: JSON(RunEvent) }`, and the generator ends once `done` and the queue is drained (`reviews/routes.ts:55-90`). The route is exempt from rate limiting (`:50`).
- `RunLogger` (`platform/run-logger.ts:36`) is the single sink: it publishes to the bus, which doubles as the buffer persisted into `run_traces.trace.log`, and mirrors to pino. A logger can fan out to several `runIds` for shared pre-work (diff load) and is narrowed per agent with `forRun` (`:45`).
- Event kinds: `info | tool | result | error` (`vendor/shared/contracts/trace.ts:9`).

## HTTP boundary

Order of enforcement per request: `onRequest` guard (`app.ts:100`) → helmet/cors/rate-limit → route zod validation → handler → error handler (`app.ts:138`). Exact statuses and bodies: [../specs/api-error-envelope.md](../specs/api-error-envelope.md).

- **Why a Host/Origin guard on a loopback server**: binding to `127.0.0.1` stops LAN peers but not DNS rebinding from the user's own browser; CORS does not stop a "simple" cross-origin POST from being delivered. So `Host` must be in `allowedHosts` (`localhost`, `127.0.0.1`, `::1` + `API_ALLOWED_HOSTS`) and any `Origin` must be one of `http://localhost:<WEB_PORT>` / `http://127.0.0.1:<WEB_PORT>` (`config.ts:89-98`, `local-only.ts:36,42`). Requests with no `Origin` (curl, MCP, CLI) pass.
- **Why the global rate limit is skipped under test**: so `inject()` suites can hammer routes (`app.ts:118`). Limits themselves: [EE-15](../specs/api-error-envelope.md#other-transport-invariants).
- **No authentication** (root [CLAUDE.md](../../CLAUDE.md) Gotchas): `LocalNoAuthProvider` returns the seeded workspace/user (`auth/local.ts:14`).

## Testing seams

`buildApp({ config, db, overrides })` is the whole seam (`app.ts:30-34`): hermetic tests pass mock adapters in `overrides` and call `app.inject()`; `*.it.test.ts` suites additionally pass a Postgres `db`. See [../../TESTING.md](../../TESTING.md).

Integration tests share **one** Postgres container per run. `vitest.workspace.ts` defines two projects that extend `vitest.config.ts`: `unit` (everything except `*.it.test.ts`, never needs Docker) and `integration` (`test/**/*.it.test.ts`), whose `globalSetup` is `test/helpers/pg-global-setup.ts`. That setup starts a `pgvector/pgvector:pg16` container, runs the migrations into a template database (`devdigest_tpl`) and `provide`s `pgAdminUrl` / `pgTemplateDb` (typed in `vitest.d.ts`); without Docker it provides empty strings and suites skip via `dockerAvailable()`. `startPg()` in `test/helpers/pg.ts` clones the template per call with `CREATE DATABASE … TEMPLATE …` and drops the clone on `stop()`, so each file keeps its own database without its own container. Vitest runs a project's `globalSetup` only when the run selects a file of that project, so unit-only commands never reach Docker.

## Blast radius

What a PR can break downstream (changed symbols, their callers, the endpoints and crons those callers reach) plus the merged PRs that touched the same files. Behaviour of record: [../../specs/blast-radius.md](../../specs/blast-radius.md). Neither route calls an LLM. Paths below are relative to `server/src/`.

### Routes

`modules/blast-radius/routes.ts`, registered as `blastRadius` in `modules/index.ts`. Both take `:id` as a uuid (`IdParams`, `modules/_shared/schemas.ts`) and resolve the workspace with `getContext()`.

| Route | Returns | Notes |
|-------|---------|-------|
| `GET /pulls/:id/blast` | `BlastRadius` (`vendor/shared/contracts/brief.ts`) | reads the persistent index, falls back to a ripgrep scan; degraded states are a **200** with `degraded` and `reason` |
| `GET /pulls/:id/prior-prs` | `PriorPrsResponse` | GitHub being unavailable is a **200** with `degraded: true`, `history: []` and a `reason` |

Errors: an unknown or foreign PR id is `NotFoundError` (404, `not_found`, message `Pull request not found`, `blast-radius/service.ts`); `prior-prs` also throws 404 `Repository not found` when the repo row is gone; a non-uuid `:id` is the usual 422. Both services run `safeParse` on their own output: a shape violation throws a plain `Error`, so it surfaces as a 500, never as a malformed 200.

### `GET /pulls/:id/blast`

```mermaid
flowchart TD
  R["route: getBlast(workspaceId, prId, req.log)"] --> P["load PR + PR file paths"]
  P --> F["repoIntel.getBlastRadius(repoId, paths)"]
  F --> M["toBlastRadius: group per changed symbol, rank, counts, summary"]
  M --> V{"BlastRadius.safeParse"}
  V -->|fail| E["plain Error, 500"]
  V -->|ok| L["log blast: served from ..."]
  L --> O["200 BlastRadius"]
```

`toBlastRadius` (`blast-radius/helpers.ts`) is pure. Per changed symbol (keyed by declaring file + name) it sorts callers by `rank` desc, then `file`, then `line`, and builds `endpoints_affected` / `crons_affected` as the sorted union of the facts of that symbol's caller files. Each caller also carries its own `endpoints` / `crons`, taken from `factsByFile[caller.file]` and omitted when empty. `rank` of a symbol is the highest caller rank (0 without callers); `callers_truncated` is `callers.length >= max_callers_per_symbol`. `downstream` is sorted by rank, caller count, symbol, file. `counts` are `symbols`, `callers`, and the distinct endpoints / crons over all symbols; `summary` is `"3 symbols · 5 callers · 2 endpoints · 1 cron"` built from the counts only (`buildSummary`). `limits` is `{ max_callers_per_symbol: 20, bfs_depth: 2 }` (`MAX_CALLERS_PER_SYMBOL`, `BFS_DEPTH` in `modules/repo-intel/constants.ts`).

**Log line.** After a successful response the service logs through `req.log` at `info`, once per request:

- message `blast: served from persistent index` when `BlastResult.source === 'persistent'`, else `blast: served from fallback`;
- fields: `prId`, `repoId`, `source`, `indexStatus` (`full` / `partial` / `degraded` / `failed` / `none`), `reason` (or `null`), `symbols`, `callers`. Ids and counts only, never PR text.

### Facade: `RepoIntel.getBlastRadius`

`modules/repo-intel/service.ts` (`getBlastRadius`, `persistentBlast`) returns a flat `BlastResult` (`repo-intel/types.ts`) tagged with `source` and `indexStatus`. It reads `repo_index_state` only when `config.repoIntelEnabled` is on (`REPO_INTEL_ENABLED`, default on, `platform/config.ts`).

| Condition | Source | `degraded` | `reason` |
|-----------|--------|-----------|----------|
| flag on, index `full` and at least one changed file | `persistent` | `false` | none |
| flag on, index `partial` and at least one changed file | `persistent` | `true` | `index_partial` |
| flag off | `fallback` | `true` | `flag_off` |
| flag on, index `degraded` or `failed` | `fallback` | `true` | the index row's `degradedReason`, else `index_failed` |
| flag on, no index row, or an index that is `full` / `partial` but with no changed files | `fallback` | `true` | `no_data` |

`fallbackReason` (`repo-intel/helpers.ts`) is the pure rule behind the three fallback rows; the declared reasons are `flag_off`, `index_failed`, `index_partial`, `repo_too_large`, `no_data` (`DegradedReason` in `repo-intel/types.ts`). `repo_too_large` is never chosen by the facade itself: it only appears when the index row stores it as its `degradedReason`. `indexStatus` is the row's status, or `'none'` when the flag is off or there is no row.

Rules shared by both paths (`repo-intel/helpers.ts`):

- **Test files are not production blast.** `isTestFile` matches `TEST_FILE_PATTERNS` (`repo-intel/constants.ts`): `.test.` / `.spec.` files of ts/tsx/js/jsx/mjs/cjs, and any path segment named `test`, `tests`, `__tests__` or `e2e`. A test file contributes no changed symbols and is never a caller; on the persistent path it is also dropped as an importer-hop source. The filter runs **before** the per-symbol cap, so the cap counts production callers only.
- **Declaring-file filter.** `excludeDeclaringFile` drops callers located in the file that declares the symbol they reach (`BlastCallerRow.viaFile`).
- **Per-symbol cap.** `capCallersPerSymbol(callers, 20)` keeps the 20 highest-ranked callers per `(viaFile, viaSymbol)` group.

Persistent path only: callers are the references whose `decl_file` resolved to a changed file (an ambiguous reference with a NULL `decl_file` is not asserted as a caller), ranked by `file_rank.rank`. Endpoints and crons come from `file_facts` of the caller files **widened by the importer hop**: `advanceImporterHop` walks `file_edges` (read through `RepoIntelRepository.getImporters`, a narrow `to_file IN (...)` query) for `BFS_DEPTH - 1` further hops (one hop with the current value 2), and `unionFactsByOrigin` gives each caller the union of the facts of itself and the files that import it. The result is `factsByFile`, keyed by caller file. The fallback path has no ranks (`rank: 0`), detects endpoints by re-reading the clone, and does not return `factsByFile`.

### `GET /pulls/:id/prior-prs`

```mermaid
flowchart TD
  A["getPriorPrs"] --> C{"cache hit for repoId:headSha, under 10 min"}
  C -->|yes| H["return cached value"]
  C -->|no| G["first 10 PR files, listPullsTouchingPaths"]
  G -->|throws| D["degraded 200, not cached"]
  G -->|ok| T["toPriorPrs: merged only, own PR out, newest first, max 10"]
  T --> S["safeParse, store in cache"]
```

- **Caps** (`blast-radius/constants.ts`): 10 files (`PRIOR_PRS_MAX_FILES`, the first 10 in PR-file order), 10 commits per path (`PRIOR_PRS_COMMITS_PER_PATH`), 10 results (`PRIOR_PRS_MAX_RESULTS`). With no files the GitHub call is skipped and `history` is `[]`.
- **Result shape** (`toPriorPrs`): one item per PR number, merged PRs only (`merged_at !== null`), the PR itself excluded, `files_overlap` is the union of the paths that led to it, newest merge first, `notes` is `''`.
- **Cache**: in-memory in `BlastRadiusService`, key `repoId:headSha`, TTL 600 000 ms (10 min), at most 100 entries with oldest-first eviction. Only successful results are cached; a degraded response is not, so the next load retries. The cache is per process and lost on restart.
- **Degraded reasons** (`classifyGitHubError`, `PriorPrsReason`): `no_github_token` when `github()` throws `ConfigError`; `rate_limited` on HTTP 429, or 403 with `x-ratelimit-remaining: 0`; `github_failed` for anything else.
- **GitHub cost** (`OctokitGitHubClient.listPullsTouchingPaths`, `adapters/github/octokit.ts`): for each path one `repos.listCommits` (`path`, `per_page = commitsPerPath`), then one `listPullRequestsAssociatedWithCommit` per **distinct** commit sha (memoised within the call), each wrapped in `withRetry` + `withTimeout`. About `paths + distinct shas` requests, at most 10 + 100 for a full request, paid once per 10-minute cache window per `(repo, PR number, headSha)`. Paths and the shas of each path are fetched sequentially (GitHub secondary rate limits). A degraded result logs one `warn` (`prior-prs: degraded`, with `prId`, `repoId`, `reason` and the error message only). The port method is on `GitHubClient` (`vendor/shared/adapters.ts`) and returns raw `PathPulls[]`; all domain filtering lives in `toPriorPrs`. `MockGitHubClient.pathPulls` can inject canned pulls or an `Error` (`adapters/mocks.ts`).

### Seed fixtures

`db/seed.ts` adds a repo-intel index fixture for the seeded PR #482 outside the `if (!pr)` block, so re-seeding an existing DB adds it. It is idempotent (`onConflictDoNothing`, and a delete + insert for `references`, which has no unique key). `clonePath` stays null, so blast is served by the persistent path. The fixture: `repo_index_state` `full`; the changed symbol `rateLimit` in `src/middleware/ratelimit.ts`; callers `handleWebhook` (`src/api/public/webhooks.ts`) and `resetBuckets` (`src/jobs/reset-buckets.ts`) plus a same-file reference that only the declaring-file filter removes; endpoint `POST /webhooks/stripe` on the first caller file, cron `0 * * * *` on the second, and `GET /public/status` in `src/api/public/index.ts`, which reaches the second caller only through a `file_edges` importer hop.

## PR Brief

A summary, risk areas and review focus of a PR, produced by one model call and stored per PR. Behaviour of record: [../../specs/pr-brief.md](../../specs/pr-brief.md). `modules/brief/routes.ts`, registered as `brief` in `modules/index.ts`; `:id` is a uuid (`IdParams`) and the workspace comes from `getContext()`. The service is the Container's single instance (`container.briefService`, `platform/container.ts`), built with narrow ports: intent, blast radius and smart diff reads, the enabled agents' attached spec docs (`projectContextService.assembleForRun`), `llm(provider)` and `resolveFeatureModel(ws, 'risk_brief')`.

| Route | Result |
|-------|--------|
| `GET /pulls/:id/brief` | `PrBriefResponse` `{ brief, stale }`. Never calls a model. No stored brief, or a stored row that no longer parses as `PrBrief`, is `{ brief: null, stale: false }`; otherwise `stale` is true when the PR's head sha moved since generation (`isStale`, `brief/helpers.ts`) |
| `POST /pulls/:id/brief` | Generates now (one model call), replaces the stored brief and returns `{ brief, stale: false }`. Rate limit 10 per minute (`routes.ts`) |

Errors: unknown or foreign PR id is 404 `not_found` (`Pull request not found`; `Repository not found` when the repo row is gone). A provider without a key throws `ConfigError`: 500 `config_error`, raised before any run row or model call. A provider failure surfaces as `ExternalServiceError`: 502 `external_service_error` (`platform/errors.ts`). Generation that does not finish in 90 s (`BRIEF_TIMEOUT_MS`, input gathering plus the model call) is 504 `brief_timeout`.

Generation (`BriefService.generate`):

- Overlapping POSTs for one PR share a single in-flight promise (`inflight` map), so the second caller pays nothing.
- Intent and blast reads are optional (`guarded`: a failure means absent); smart diff is required; spec docs are the union of every enabled agent's docs, agents sorted by name then id. Absent inputs are recorded in `missing_inputs` (`intent`, `blast`, `description`, `specs`).
- Input is capped (`INPUT_BUDGET` in `brief/constants.ts`: 12 000 tokens total, 6 000 specs, 1 500 description, 150 files, 100 callers, 800 intent). The model sees file path, role and line counts only, never a patch.
- One `completeStructured` call: schema `PrBriefGenerated`, `maxTokens` 2000, `maxRetries` 1. The output is sanitised against the changed-file paths plus the blast caller paths that were sent (`sanitizeGenerated`); removed refs are counted in `dropped_refs`; risks are capped at 8 and review focus at 10 (`OUTPUT_CAPS`).
- The result is validated with `PrBrief.safeParse` and upserted into `pr_brief` (one row per PR, keyed by `pr_id`, cascade-deleted with the PR). A failure keeps the previous stored brief.
- Run row: `createBriefRun` inserts an `agent_runs` row with `kind='brief'`, `agent_id` null, `source='local'`, status `running` just before the model call; `completeBriefRun` closes it as `done` (duration, tokens, cost, `attempts`) or `failed` (error text cut to 500 chars). `agent_runs.attempts` (migration `db/migrations/0018_loose_smiling_tiger.sql`) holds the structured-output attempts of that one call, reprompts included; it is null for review runs and for failed brief runs. A late result after the timeout is not stored and does not touch the run row.
- Logs (`brief.generated`, `brief.failed`, `brief.unreadable`) carry ids, model and counts, never PR, doc or model text.
