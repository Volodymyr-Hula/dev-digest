# Spec — review flow

The full cycle from `POST /pulls/:id/review` to persisted, grounded findings. Each `RF-n` is a checkable statement; `file:line` refs are `server/src/…` unless prefixed `reviewer-core/`. Wiring background: [../docs/architecture.md](../docs/architecture.md). PR import (precondition) is in [pr-import.md](pr-import.md); error bodies in [api-error-envelope.md](api-error-envelope.md).

```mermaid
sequenceDiagram
  participant C as client
  participant R as routes.ts
  participant S as ReviewService
  participant X as ReviewRunExecutor
  participant E as reviewer-core
  participant DB as Postgres
  participant B as RunBus
  C->>R: POST /pulls/:id/review {agentId | agentIds | all}
  R->>S: runReview
  S->>DB: one transaction: multi_agent_runs (agentIds only) + agent_runs (status=queued)
  S-->>C: 200 { pr_id, multi_agent_run_id, runs[], reviews: [] }
  S--)X: executeRuns (fire-and-forget)
  C->>B: GET /runs/:id/events (SSE, replay-first)
  X->>X: loadDiff (git, else GitHub import, else stored pr_files)
  par at most 4 agents at a time
    X->>DB: claim: queued → running (no row: skip, no LLM call)
    X->>X: repo-intel context (best effort)
    X->>E: reviewPullRequest(...)
    E->>E: assemble, LLM, reduce, ground, score
    X->>DB: reviews, findings, last_reviewed_sha, agent_runs=done, run_traces
    X->>B: complete(runId)
  end
```

## Endpoints

| Route | Handler | Notes |
|-------|---------|-------|
| `POST /pulls/:id/review` | `reviews/routes.ts:28` | body `{ agentId?, agentIds?, all? }`; 10/min rate limit |
| `GET /runs/:id/events` | `:49` | SSE, no rate limit (`:50`) |
| `GET /pulls/:id/runs/active` | `:95` | `queued` and `running` rows (`repository/run.repo.ts` `activeRunsForPull`) |
| `GET /pulls/:id/runs` | `:101` | all runs, `ran_at` desc, then `id` desc (runs of one request share `ran_at`) |
| `GET /runs/:id/trace` | `:121` | one `run_traces` document |
| `GET /pulls/:id/reviews` | `:129` | reviews newest-first with findings |
| `POST /runs/:id/cancel` | `:114` | see [Cancellation](#cancellation) |
| `DELETE /runs/:id` | `:107` | run + its review + trace |
| `DELETE /reviews/:id` | `:135` | review + findings |
| `POST /findings/:id/accept\|dismiss\|learn` | `:143` | triage; `learn` stores a memory entry |

## 1. Run creation (synchronous part)

- **RF-1** `:id` must be a uuid, else 422 (`IdParams`, `modules/_shared/schemas.ts`). The body is parsed manually with `RunRequest.parse(req.body ?? {})` (`routes.ts:32`), so an empty/absent body is valid and a bad body is a `ZodError` mapped to 422.
- **RF-2** Target resolution (`reviews/service.ts` `resolveTargets`): `agentIds` present → those agents, once each in first-seen order (it wins over `all` and `agentId`); any id unknown in the workspace → 404 before anything is inserted. The contract requires 1–20 UUIDs, else 422. Otherwise `all` truthy → `agentsRepo.listEnabled(workspaceId)` (wins over `agentId`); else `agentId` → `getById`, missing → 404 `not_found`; none → 400 `invalid_run_request`.
- **RF-3** The PR must exist **in the caller's workspace** (`pull.repo.ts:9`) else 404 "Pull request not found"; its repo must exist else 404 "Repo not found" (`service.ts:110-114`).
- **RF-4** One `agent_runs` row per target is inserted **before** the response, all in one transaction, with `status='queued'`, `source='local'`, the agent's `provider`/`model` and its name in `agent_name`, which survives the agent's deletion (`run.repo.ts` `createReviewRuns`). A request with `agentIds` also inserts one `multi_agent_runs` row that every run references through `multi_agent_run_id`; `agentId` and `all` create none. `run_id` is `agent_runs.id`.
- **RF-5** The response is `200 { pr_id, multi_agent_run_id, runs: [{ run_id, agent_id, agent_name }], reviews: [] }`; `multi_agent_run_id` is null for `agentId` and `all`. `reviews` is always empty; results are read later via `GET /pulls/:id/reviews`.
- **RF-6** Execution is fire-and-forget: `void executor.executeRuns(...).catch(log)` (`service.ts:133`). It does **not** use `JobRunner`: no `jobs` row, no timeout, no retry.

## 2. Context assembly (`reviews/run-executor.ts`)

- **RF-7** One `RunLogger` fans out over all queued run ids (`run-executor.ts:65`); shared pre-work events land in every run's buffer and therefore in every run's persisted trace.
- **RF-8** Diff load (`diff-loader.ts:20-37`): `container.git.diff({owner,name}, pull.base, pull.headSha)`; if that throws (a shallow clone has no merge base) **or** yields zero files, the reason goes to the run log and the PR is imported from GitHub, whether or not files are stored (`pullDetailService.importFromGitHub`, [pr-import.md](pr-import.md) PI-12). The diff is built from the patches in that answer (files without a patch are skipped), and the run continues with its description and head: `prDescription`, intent and RF-24 use them. Only when the import fails is the diff rebuilt from the stored `pr_files.patch` rows, with a warning in the run log that they may be older than the head; with nothing stored that is an error too. A diff that is still empty is an error (RF-9), so no agent runs, and no LLM is called, on a PR nobody has seen. GitHub returns at most the first 100 files (no pagination). The result is a parsed `UnifiedDiff`.
- **RF-9** If the diff load throws, every run that is still `queued` is failed together (one cancelled meanwhile stays `cancelled`): `status='failed'`, `error='Failed to load PR diff: …'`, tokens 0, `cost_usd` null, `grounding='0/0 passed'`, a trace built from the bus buffer is saved, and the bus completes (`run-executor.ts` `failAll`, `run.repo.ts` `failQueuedRun`).
- **RF-10** Agents run **in parallel, at most 4 at a time per request** (`REVIEW_CONCURRENCY`, one `PQueue` per `executeRuns` call); the rest stay `queued` and start in request order as slots free up. Two requests have separate limits. A run starts only by claiming its row (`claimQueuedRun`: `queued` → `running`); without a row to claim it was cancelled or deleted, so its log is saved and no LLM call is made. Diff and intent are resolved once per request. A failure in one agent never affects the others (`runQueuedJob` catches everything).
- **RF-11** The provider comes from `container.llm(agent.provider)` (`:161`). A missing key throws `ConfigError`, which is caught below and persisted as a failed run (not a 5xx on the original request).
- **RF-12** Repo-intel enrichment runs only when `agent.repoIntel !== false` (`:169`). Three best-effort inputs: callers digest (`getCallerSignatures(repoId, changedFiles, 10)`, `:340`), repo map (omitted when `degraded` or blank, `:374`), rank note (only files with `percentile >= 95`, `:398`). Any enrichment error is logged as an `info` event (the rank note swallows it silently, `:402`) and the input is omitted; enrichment can never fail a run.
- **RF-13** The task text is `taskLine(pull)` (`reviews/helpers.ts:82`) plus the rank note. It instructs the model to review the whole diff, allow zero findings, and never downgrade a security/correctness finding because of PR text. PR body is passed as `prDescription` only when non-empty (`:206`).
- **RF-14** Skills: every skill linked to the agent (`agents.linkedSkills`, ordered by skill name) with `enabled = true` is passed to the engine **in full** as `skills` — rendered by `renderSkillsForPrompt` (`reviews/helpers.ts`) as `### <name>\n<body>`; a skill with `trusted = false` is wrapped with `wrapUntrusted('skill-<name>', …)`. No skills → the section is omitted. The run logs `Attached N skill(s): …` and the trace records `skills_used: [{skill_id, name, version}]` (`[]` on failure traces). Agents use the skill's **active** version: the `skills` row holds the active content (`version` = active version); editing records `max(version)+1` and activates it, `POST /skills/:id/versions/:v/activate` switches back to an older snapshot without recording a new one. Imported skills (`source` `imported_url`/`imported_file`) default to `trusted = false`. `memory` is still **not** passed; the trace has `memory_pulled: []`.
- **RF-14a** Project context (SPEC-01, `specs/project-context.md`): `resolveProjectContext` calls `container.projectContext.assembleForRun({ workspaceId, agentId, repo })` (`modules/project-context/service.ts`). Requested paths = the agent's attached docs (`agent_context_docs`, by position), then docs of its **enabled** linked skills (`skill_context_docs`, skills by name, then position), deduplicated with every source kept. Each path is re-validated against `PROJECT_DOCS_GLOBS` and read from the clone's working tree (realpath containment, no symlinks, ≤ 2 MB, UTF-8); a doc over 8000 tokens is cut to its head plus `[truncated: 8000 of N tokens]`, and a doc that would push the total over 20000 tokens is `skipped_budget` (later docs still fit). No LLM call. Injected docs go to the engine as `specs: { path, content }[]` (omitted when none). When anything was requested the run logs `Project context: N doc(s), ≈T tokens`; the trace records `specs_read` (injected paths, prompt order), `project_context` (one entry per requested path: `sources`, `tokens`, `status` ∈ included/truncated/missing/unreadable/skipped_budget, `reason`) and `project_context_tokens`. Any error is logged as `info` and the run continues without the section (NFR-07). The same section repeats in every map-reduce chunk prompt.

## 3. Engine call (`reviewer-core/src/review/run.ts`)

Engine behaviour (mode selection, cancellation checkpoints, repair retries, reduce, grounding, score) is owned by `reviewer-core` and pinned in [review-contract.md](../../reviewer-core/specs/review-contract.md) and [grounding.md](../../reviewer-core/specs/grounding.md). The server-side invariants are:

- **RF-15** The strategy passed is `agent.strategy ?? 'single-pass'` (`run-executor.ts:198`). The fallback is dead code: `agents.strategy` is `notNull default 'single-pass'` (`db/schema/agents.ts:20`).
- **RF-16** The executor passes `checkCancelled` that throws `RunCancelledError` when `runBus.isCancelled(runId)` (`run-executor.ts:210-211`). The engine calls it before each chunk's LLM call (reviewer-core C4), so a single-pass run has exactly one checkpoint.
- **RF-17** Tokens and cost recorded on the run are the engine's chunk totals (reviewer-core C12).
- **RF-18** The persisted `verdict` is the model's and the persisted `score` is the engine's recomputation (reviewer-core C9, C10).

## 4. Grounding and scoring

- **RF-19** Only findings kept by the grounding gate are persisted (reviewer-core R1–R4); drops are emitted as `info` events into the run log.
- **RF-20** Pinned server-side example: one kept CRITICAL ⇒ score 65 (`test/reviews.it.test.ts:160`).
- **RF-21** The engine's `grounding` string (reviewer-core G7) is stored on `agent_runs.grounding` and `trace.stats.grounding`.

## 5. Persistence (success path)

Written in this order, as independent statements (no transaction wraps them):

1. **RF-22** `reviews` row: `kind='review'`, `agent_id`, `run_id`, model's `verdict`/`summary`, recomputed `score`, `model=agent.model` (`run-executor.ts:219`). `reviews.run_id` has **no FK** to `agent_runs` (`db/schema/reviews.ts:19`).
2. **RF-23** `findings` rows for the kept findings only; `kind` defaults to `'finding'`; `accepted_at`/`dismissed_at` null (`review.repo.ts:29-55`). `evidence` is not persisted (`reviews/helpers.ts` returns `evidence: null`).
3. **RF-24** `pull_requests.last_reviewed_sha :=` the commit whose diff the agents saw (`LoadedDiff.reviewedSha`): `pull.headSha` for a git diff, GitHub's `head_sha` after an import. A review of stored files (GitHub unreachable) leaves it unchanged, because their commit is not known, so the PR stays `needs_review`. This drives the `needs_review/reviewed/stale` status ([pr-import.md](pr-import.md#review-status-derivation)).
4. **RF-25** `agent_runs` updated to `status='done'` with `duration_ms`, `tokens_in/out`, `cost_usd`, `findings_count = rows inserted`, `grounding`, `score`, `blockers = countBlockers(kept, agent.ciFailOn)`, `error=null` (`:244-255`). `blockers` is a run-time snapshot, not live triage state.
5. **RF-26** `run_traces` upserted by `run_id` (`run.repo.ts:179-184`): `config{agent,version,provider,model,pr,source:'local'}`, `stats`, `prompt_assembly`, `tool_calls` (one `review_file` entry per chunk), `raw_output`, `log` = the run's full bus buffer including shared pre-work (`:257-289`). One document per run; deleting the run cascades it (`db/schema/runs.ts:35-40`).
6. **RF-27** `runBus.complete(runId)` is called **last** (`:290`). A client that refetches on SSE `done` always sees the review, run row and trace.

## 6. Failure and cancellation paths

- **RF-28** Any throw inside a single agent's run (provider, LLM, grounding, DB) is caught in `runOneAgent` (`:293`): `status` = `'cancelled'` for `RunCancelledError`, else `'failed'`; `error` = `'Cancelled by user'` or the message; tokens 0, `cost_usd` null, `findings_count` 0, `grounding='0/0 passed'`; trace built from the buffer; bus completed; error re-thrown to `executeRuns`, which only logs (`:297-317`).
- **RF-29** Consequence: tokens and cost spent by a run that fails after the LLM call are **not** recorded (zeroed at `:304-306`).
- **RF-30** The statuses are `queued → running → done | failed | cancelled`, the last three terminal; `queued` can also go straight to `failed` or `cancelled`. Reaching a terminal status sets `finished_at`, except in the reaper (RF-32). `agent_runs.status` is free `text` in the schema, so this is enforced by TypeScript only (`repository.ts` `completeAgentRun` signature).

### Stale-run reaping

- **RF-31** `buildApp` **awaits** `ReviewService.reapStaleRuns()` before registering plugins or listening (`app.ts:82`), so a fresh process has no live runs of its own and every `queued` or `running` row is orphaned. It updates **all** of them to `'failed'` and returns the count (`run.repo.ts` `reapStaleRuns`), logged at info when > 0. A reaper error is logged and non-fatal (`app.ts:84-86`).
- **RF-32** The reaper sets `status` and `error` (`INTERRUPTED_RUN_ERROR`, `reviews/constants.ts`). It does **not** set `finished_at` (the restart time is not when the run ended) or `duration_ms`, does not write a trace, and is not workspace-scoped, so `GET /runs/:id/trace` returns 404 for it.
- **RF-33** Single-instance assumption: [../CLAUDE.md](../CLAUDE.md) Gotchas (`app.ts:79`).

### Cancellation

- **RF-34** `POST /runs/:id/cancel` → `ReviewService.cancelRun` (`service.ts:85-90`): publish an info event, `runBus.cancel(runId)`, `cancelRunIfActive` (`UPDATE … SET status='cancelled', error='Cancelled by user', finished_at=now WHERE id=? AND status IN ('queued','running')`), then `runBus.complete(runId)`. Response `{ ok: true }` regardless of whether anything was running. Works for orphaned runs because the DB row is updated directly. A run cancelled while `queued` never starts, because its row can no longer be claimed (RF-10).
- **RF-35** Intended: a live runner stops at its next checkpoint (RF-16), persists `status='cancelled'`, `error='Cancelled by user'`.
- **KNOWN GAP (open, runs already `running` only)** `RunBus.complete` deletes the `cancelled` flag (`platform/sse.ts:79`) and `cancelRun` calls it immediately after one awaited UPDATE. Unless the engine reaches a checkpoint in that window, `isCancelled` is already false and the run continues; `completeAgentRun` is an unconditional update by id (`run.repo.ts:161-175`), so it would then overwrite `cancelled` with `done`. Not covered by tests; cancelling a queued run is (`test/reviews-multi.it.test.ts`).

## 7. SSE stream

- **RF-36** `GET /runs/:id/events` replays the run's buffered events, then streams live ones, and ends after `done` once the queue drains (`reviews/routes.ts:55-90`). Frame: `id = seq`, `event = kind` (`info|tool|result|error`), `data = JSON(RunEvent{runId,seq,kind,msg,t,data?})` (`:80-84`).
- **RF-37** `seq` is per-run, starts at 1, strictly increasing (`sse.ts:53-54`); `t` is local `HH:MM:SS`.
- **RF-38** A subscriber arriving after completion gets the full replay and then the stream ends (`sse.ts:90-98`; test `reviews.it.test.ts:360`).
- **KNOWN GAP (open)** A run id the bus has never seen in this process (reaped run, or server restarted) is never "completed": the stream stays open, silent, until the client disconnects (`onDone` → `emitterFor` at `sse.ts:97`).
- **KNOWN GAP (open)** `complete()` frees only the emitter; per-run `buffers`, `seq` and `completed` are never deleted (`sse.ts:76-84`; no `delete` of those maps anywhere), so memory grows with run count until restart.

## 8. Cost tracking

- **RF-39** Per-call `costUsd` comes from the adapter: OpenAI/Anthropic via the static table `estimateCost` (`adapters/llm/pricing.ts:37`), OpenRouter via `PriceBook.estimate` (live `/models` prices, 6 h TTL, synchronous; cold or failed cache falls back to the static table; `platform/price-book.ts:34`).
- **RF-40** An unpriced model yields `null` (`pricing.ts:39`); how chunk costs combine into the run total is reviewer-core C12.
- **RF-41** The total is a **snapshot** stored on `agent_runs.cost_usd` (double precision) at completion and never recomputed. It is surfaced as `cost_usd` on `GET /pulls/:id/runs` (`run.repo.ts:62`), `trace.stats.cost_usd`, and `GET /repos/:id/pulls` as the **sum** over all `status='done'` local runs of the PR (`pulls/repository.ts`, `source = 'local'`); `null` for PRs without a successful priced run. Pinned by `test/reviews.it.test.ts:215` (single-pass mock run ⇒ 100/50 tokens, `0.001`).

## 9. Triage and deletion

- **RF-42** `POST /findings/:id/accept|dismiss`: the finding's PR must belong to the caller's workspace, else 404 "Finding not found" (`reviews/findings.ts:18`). Accept sets `accepted_at` and clears `dismissed_at`; dismiss does the inverse, so the two are mutually exclusive (`review.repo.ts:126,139`). Returns `{ finding }`.
- **RF-43** `POST /findings/:id/learn` (same scoping and 404 as RF-42) stores one `memory` row of kind `learning`, scope `repo`, with the finding's title, rationale and suggestion as content and `source_finding_id` pointing at the finding. The unique index on `source_finding_id` makes it idempotent: a repeated or parallel call returns the existing entry. The text is stored as data and enters no prompt. All finding actions and `GET /pulls/:id/reviews` return `memory_id`. `reply` is in `FindingActionKind` but not routed.
- **RF-44** `DELETE /runs/:id` deletes the run's `reviews` (workspace-scoped) first, because `reviews.run_id` has no FK, then the `agent_runs` row (trace cascades); returns `{ ok: boolean }` (no 404) (`run.repo.ts:78-91`). `DELETE /reviews/:id` returns 404 when absent; findings cascade (`review.repo.ts:83`).
- **RF-45** PR-list `severity_counts` tallies the latest review's findings with `dismissed_at IS NULL`, so it tracks triage live; `agent_runs.blockers` does not (`pulls/routes.ts:142`; test `reviews.it.test.ts:272`). *(uncommitted working-tree change at time of writing)*

## Workspace scoping

Scoped by `workspace_id`: run creation, `GET /pulls/:id/(runs|runs/active|reviews|multi-agent)`, `GET /multi-agent-runs/:id`, `GET /agents/run-estimates`, `DELETE /runs/:id`, `DELETE /reviews/:id`, finding actions. **Not** scoped (route calls `getContext` but the lookup is by run id only): `GET /runs/:id/events`, `GET /runs/:id/trace`, `POST /runs/:id/cancel`, and the boot reaper. Harmless with the single seeded workspace; must change before multi-workspace.

## Multi-agent reads (`modules/multi-agent`)

Spec: [../../specs/multi-agent-review.md](../../specs/multi-agent-review.md). No LLM or GitHub call.

- **RF-46** `GET /multi-agent-runs/:id` returns the PR, totals, one column per agent run (by agent name, then run id) and every location group. A column has findings, verdict, score and summary only while its run is `done`. `total_duration_ms` is the latest `finished_at` minus the parent's `ran_at` (up to now while a run is active; null when nothing recorded a finish); `total_cost_usd` sums the known costs.
- **RF-47** Findings share a group when they name the same file and their line ranges overlap, directly or through other findings (`helpers.ts` `groupFindings`, `platform/finding-location.ts`). Each group has one verdict per column: the highest severity, `ignored` (done, nothing here) or `no_result` (not done). It is a conflict when the done agents' verdicts differ.
- **RF-48** `GET /pulls/:id/multi-agent` returns `{ latest: { id, ran_at } | null }`. `GET /agents/run-estimates` returns, per agent, the mean duration and cost of its latest 10 `done` review runs on its current model; nulls and `sample_size: 0` without any.

## Tests that pin this

`test/reviews-multi.it.test.ts` (parallel runs, queue, cancel, reaper), `test/multi-agent.it.test.ts`, `test/findings-learn.it.test.ts`, `test/multi-agent-helpers.test.ts`, `test/finding-location.test.ts`, `test/reviews.it.test.ts` (run + grounding `:160`, cost `:215`, severity counts `:272`, finding actions `:329`, SSE `:360`, run-all `:386`), `test/grounding.test.ts`, `test/reviews-helpers.test.ts`, `reviewer-core/test/`.
