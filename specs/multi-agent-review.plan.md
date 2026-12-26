<!-- planner-plan -->
# Plan — Multi-Agent Review
Spec: specs/multi-agent-review.md (SPEC-05)

## Handoff — read first

Written on 2026-12-24 for an implementation session that has only the files on disk. State: spec approved by the user, plan reviewed, **no code written, nothing committed, nothing installed, no test run**. Untracked files that belong to this work: `specs/multi-agent-review.md`, `specs/multi-agent-review.plan.md`, `specs/multi-agent-review/*.png` (5 designs); modified: root `INSIGHTS.md`.

**Where to work.** Only in the worktree `E:\projects\personal\dev-digest\.claude\worktrees\feat-multiagent`, branch `feat-multiagent`, created from `71e7884`. Do not edit the root checkout `E:\projects\personal\dev-digest` (branch `feat/multi-agent-review`, a different branch with a similar name); it has uncommitted `agent-runner/` files that are not part of this work. `git stash` is shared between worktrees: do not use a bare `git stash` / `git stash pop`.

**User decisions** (also in the spec, IN-07…IN-19):
- Agents run in parallel, at most 4 at a time per request, the rest `queued`.
- Grouping: same file + overlapping lines (the evals rule). No text similarity, no LLM.
- Learn: a minimal write to `memory`. No Memory page, embeddings or prompt use.
- "did not flag" is shown without a reason. "Reply to author" is not built.
- After starting a run the user lands on the results page.
- "Show only conflicts": off = all groups, on = conflicts only.
- Disabled agents are listed and labelled, not ticked, but can be ticked.
- History: a permanent URL per run plus a link to the PR's latest run. No list.
- Process: spec → plan → code. Spec defaults (10 latest runs, duration formula, 20 agents, 3 s, UX-01, UX-02) were confirmed by the approval.
- Scope: PR page, Multi-Agent Review, the multi-run service and its new files. `ci/` and `agent-runner/` are not changed.
- **Paid runs:** the measurement (T-017), its warm-up and its intent derivation use the user's LLM key. Show a cost estimate and get the user's explicit permission in that session before the first paid call. The spec approval is not that permission.

**Environment.** Nothing is set up in this worktree yet: no `node_modules`, no `.env`. Docker was not running when this was written.
1. Install per package: `pnpm install --frozen-lockfile` (pnpm 10 only) in `server/` and `client/`, `npm ci` in `reviewer-core/` and `e2e/`.
2. Create `server/.env` and `client/.env` from the `.env.example` files with:
   - server: `DATABASE_URL=postgres://devdigest:devdigest@localhost:55432/devdigest_multiagent`, `API_PORT=13101`, `WEB_PORT=13100`
   - client: `NEXT_PUBLIC_API_BASE=http://localhost:13101`, `WEB_PORT=13100`
3. The container `devdigest-postgres` (:55432) is shared; only the database is ours. Create it once if missing: `docker exec devdigest-postgres psql -U devdigest -d postgres -c "CREATE DATABASE devdigest_multiagent"`. Never touch the databases `devdigest` and `devdigest_ci`, never remove the container or its volume (no `docker compose down -v`).
4. Do not use `./scripts/dev.sh`. Start the API with `pnpm dev` in `server/`, the web app with `pnpm exec next dev -p 13100` in `client/` (`pnpm dev` there hardcodes 13000).
5. The parallel session owns `devdigest_ci` and ports 13201 / 13200.

**Windows trap (confirmed in code).** `pnpm db:migrate` and `pnpm db:seed` exit 0 without doing anything: `server/src/db/migrate.ts` and `seed.ts` compare `import.meta.url` (`file:///E:/…`) with `` `file://${process.argv[1]}` `` (`file://E:\…`), which is never equal. Do not fix these files in this branch; the supervising session is raising it with the user. Call the exports instead, from `server/` in Git Bash (NOT_CHECKED: these commands were not run):
```sh
export DATABASE_URL=postgres://devdigest:devdigest@localhost:55432/devdigest_multiagent
pnpm exec tsx -e "import('./src/db/migrate.ts').then((m) => m.runMigrations(process.env.DATABASE_URL)).then(() => console.log('migrated'))"
pnpm exec tsx -e "Promise.all([import('./src/db/client.ts'), import('./src/db/seed.ts')]).then(async ([c, s]) => { const h = c.createDb(process.env.DATABASE_URL); console.log(await s.seed(h.db)); await h.close(); })"
```
Then check the result in the database (`\d agent_runs`, `select count(*) from agents`), never by exit code. The integration tests call `runMigrations` directly and are not affected. `scripts/e2e.sh:129-131` calls the same two commands, so on Windows it starts on an empty database until the trap is fixed: see T-015.

**Migrations.** Drizzle compares only the newest applied timestamp, so two branches on one database skip each other's migrations silently. That is why this branch has its own database.

**Task order.** T-001 → T-002 → { T-003 → T-004 } ∥ T-005 ∥ T-006 ∥ T-007 → T-008 ∥ T-009 → tests T-010…T-014 → T-015 → T-016 → T-017. T-001, T-002, T-015 and T-017 are done by the main session. T-006 and T-007 need only T-001. After T-016: `architecture-reviewer`, `security-reviewer` and `plan-verifier` on the change set, then the `engineering-insights` wrap-up. Commit or push only when the user asks; before a push run `pr-self-review`.

**Defaults to follow unless the user says otherwise:** no Cancel button on the results page (PR page only); the label stays "Reject"; `/runs/:id/trace` and `/events` stay unscoped by workspace as today; the PR page's one-stream-per-run behaviour is not changed.

## Coverage

Test files are named in short form; full paths are in the Test plan.

| AC / EC / NFR / MC ID | Tasks | Test |
|---|---|---|
| AC-001 | T-005, T-007, T-008 | client `RunReviewDropdown.test.tsx` (every agent: checkbox, name, duration) |
| AC-002 | T-008 | client `RunReviewDropdown.test.tsx` (open → only enabled ticked; reopen resets) |
| AC-003 | T-008 | client `RunReviewDropdown.test.tsx` ("disabled" label) |
| AC-004 | T-008 | client `RunReviewDropdown.test.tsx` (N in the button follows ticks) |
| AC-005 | T-008 | client `RunReviewDropdown.test.tsx` (nothing ticked → disabled) |
| AC-006 | T-008 | client `RunReviewDropdown.test.tsx` (Clear) |
| AC-007 | T-007, T-008 | client `RunReviewDropdown.test.tsx` (`router.push` to the results URL) |
| AC-008 | T-008 | client `RunReviewDropdown.test.tsx` (rejected POST → same ticks, picker open) |
| AC-009 | T-008 | client `RunReviewDropdown.test.tsx` (`warnMerged`) |
| AC-010 | T-008 | client `RunReviewDropdown.test.tsx` (Configure agents… → `/agents`) |
| AC-011 | T-008 | client `RunReviewDropdown.test.tsx` (no agents → create link, no run button) |
| AC-012 | T-007 | client `app-shell/helpers.test.ts` (GLOBAL group, href, active key); e2e flow 15 |
| AC-013 | T-008 | client `ConfigureRunView.test.tsx`; e2e flow 15 |
| AC-014 | T-008 | client `ConfigureRunView.test.tsx` |
| AC-015 | T-005, T-008 | client `ConfigureRunView.test.tsx`; e2e flow 15 |
| AC-016 | T-008 | client `ConfigureRunView.test.tsx` (PR change resets the ticks) |
| AC-017 | T-008 | client `ConfigureRunView.test.tsx` (Select all leaves disabled agents alone) |
| AC-018 | T-005 | server-it `multi-agent.it.test.ts` (12 runs → newest 10; other model, failed, other kind excluded) |
| AC-019 | T-005, T-008 | client `run-estimates.test.ts`, `ConfigureRunView.test.tsx`; e2e flow 15 |
| AC-020 | T-007 | client `run-estimates.test.ts` |
| AC-021 | T-007 | client `run-estimates.test.ts` (longest wins; sum/4 wins) |
| AC-022 | T-007, T-008 | client `run-estimates.test.ts`, `ConfigureRunView.test.tsx` |
| AC-023 | T-005, T-008 | server-it `multi-agent.it.test.ts`; client `ConfigureRunView.test.tsx` |
| AC-024 | T-008, T-009 | client `MultiAgentRunView.test.tsx` (link `?pr=482`), `ConfigureRunView.test.tsx` (`?pr=` preselects) |
| AC-025 | T-008 | client `ConfigureRunView.test.tsx` (PR list error; agent list error; Retry refetches) |
| AC-026 | T-001, T-003 | server-it `reviews-multi.it.test.ts` |
| AC-027 | T-001, T-003 | server-it `reviews-multi.it.test.ts` (LLM gate still closed when the POST answers) |
| AC-028 | T-003 | server-it `reviews-multi.it.test.ts` (404, row counts unchanged) |
| AC-029 | T-001, T-003 | server-unit `contracts.test.ts`; server-it `reviews-multi.it.test.ts` (0 and 21 ids → 422, no rows) |
| AC-030 | T-003 | server-it `reviews-multi.it.test.ts` (`multi_agent_run_id: null`) + existing `reviews.it.test.ts` |
| AC-031 | T-003 | server-it `reviews-multi.it.test.ts` (gated LLM: max in flight = 4) |
| AC-032 | T-003 | server-it `reviews-multi.it.test.ts` (release one → the fifth starts) |
| AC-033 | T-003 | server-it `reviews-multi.it.test.ts` (git diff spy and intent fake called once) |
| AC-034 | T-003 | server-it `reviews-multi.it.test.ts` (one agent throws, the rest `done` with findings) |
| AC-035 | T-003 | server-it `reviews-multi.it.test.ts` (diff load throws → all `failed` with the load error) |
| AC-036 | T-003 | server-it `reviews-multi.it.test.ts` (cancel the queued fifth → no LLM call for it) |
| AC-037 | T-003 | server-it `reviews-multi.it.test.ts` (queued + running rows, second `buildApp` → `failed` + error text) |
| AC-038 | T-005, T-009 | server-it `multi-agent.it.test.ts`; client `MultiAgentRunView.test.tsx` |
| AC-039 | T-005, T-009 | server-it `multi-agent.it.test.ts`; client `AgentColumnCard.test.tsx` |
| AC-040 | T-001, T-009 | client `AgentColumnCard.test.tsx` (five statuses as text) |
| AC-041 | T-007 | client `multi-agent.test.tsx` (polls every 2 s while active, stops when all are terminal) |
| AC-042 | T-003, T-009 | client `AgentColumnCard.test.tsx` (reason as plain text) |
| AC-043 | T-006, T-009 | client `MultiAgentRunView.test.tsx` (View trace → `trace=` and drawer) |
| AC-044 | T-006, T-009 | client `MultiAgentRunView.test.tsx` (queued/running column → drawer gets `running`) |
| AC-045 | none (exists) | server-it `reviews-multi.it.test.ts` (trace stats + `grounding dropped "…"` in the saved log); client `RunTraceDrawer.test.tsx` (log line shown) |
| AC-046 | T-005, T-009 | server-unit `multi-agent-helpers.test.ts` (duration, cost sum); client `RunHeader.test.tsx` |
| AC-047 | T-005, T-009 | server-it `multi-agent.it.test.ts` (404); client `MultiAgentRunView.test.tsx` |
| AC-048 | T-009 | client `AgentColumnCard.test.tsx` |
| AC-049 | T-009 | client `MultiAgentRunView.test.tsx` (`view=tabs`) |
| AC-050 | T-009 | client `TabsView.test.tsx` |
| AC-051 | T-009 | client `TabsView.test.tsx` |
| AC-052 | T-006, T-009 | client `TabsView.test.tsx`, `FindingCard.test.tsx` (severity text) |
| AC-053 | T-009 | client `TabsView.test.tsx` |
| AC-054 | T-006, T-009 | client `TabsView.test.tsx` |
| AC-055 | T-007, T-009 | client `TabsView.test.tsx` (accept → refetched card shows "accepted") |
| AC-056 | T-001, T-004 | server-it `findings-learn.it.test.ts` |
| AC-057 | T-001, T-004 | server-it `findings-learn.it.test.ts` (sequential + two parallel calls → one row, same id) |
| AC-058 | T-006, T-009 | client `FindingCard.test.tsx` |
| AC-059 | T-009 | client `MultiAgentRunView.test.tsx` (`view=tabs&agent=…&finding=…`, card expanded) |
| AC-060 | T-007, T-009 | client `TabsView.test.tsx` (failed POST → card unchanged) |
| AC-061 | T-002, T-005 | server-unit `multi-agent-helpers.test.ts` |
| AC-062 | T-005, T-009 | server-unit `multi-agent-helpers.test.ts` (every id in exactly one group); client `DisagreementBlock.test.tsx` |
| AC-063 | T-005 | server-unit `multi-agent-helpers.test.ts` (takes = columns) |
| AC-064 | T-005 | server-unit `multi-agent-helpers.test.ts` |
| AC-065 | T-005, T-009 | server-unit `multi-agent-helpers.test.ts`; client `DisagreementBlock.test.tsx` |
| AC-066 | T-005, T-009 | server-unit `multi-agent-helpers.test.ts` (four non-done statuses) |
| AC-067 | T-005 | server-unit `multi-agent-helpers.test.ts` (truth table) |
| AC-068 | T-009 | client `DisagreementBlock.test.tsx` |
| AC-069 | T-009 | client `DisagreementBlock.test.tsx` |
| AC-070 | T-009 | client `MultiAgentRunView.test.tsx` (region present in both views) |
| AC-071 | T-009 | client `DisagreementBlock.test.tsx` |
| AC-072 | T-017 | review of the record |
| AC-073 | T-017 | review of the record |
| AC-074 | T-017 | review of the record |
| EC-01 | T-003, T-009 | `reviews-multi.it.test.ts` (one id); `DisagreementBlock.test.tsx` |
| EC-02 | T-003 | `reviews-multi.it.test.ts` (duplicate id → one run) |
| EC-03 | T-003, T-009 | = AC-031, AC-032 tests; `AgentColumnCard.test.tsx` (queued) |
| EC-04 | T-009 | `MultiAgentRunView.test.tsx` (all failed) |
| EC-05 | T-001, T-003, T-005 | `multi-agent.it.test.ts` (delete the agent → column keeps the name, `agent_id` null) |
| EC-06 | T-005 | `multi-agent.it.test.ts` (DELETE `/runs/:id` → column and findings gone) |
| EC-07 | T-005 | `multi-agent-helpers.test.ts` |
| EC-08 | T-002, T-005 | `finding-location.test.ts` |
| EC-09 | T-005, T-009 | `multi-agent-helpers.test.ts` (null cost left out); `AgentColumnCard.test.tsx` ("—") |
| EC-10 | T-003, T-007 | = AC-037 test; `multi-agent.test.tsx` (polling stops on terminal) |
| EC-11 | T-007, T-009 | `MultiAgentRunView.test.tsx` (state only from GET + URL) |
| EC-12 | T-003 | `reviews-multi.it.test.ts` (two requests → two parents, each reaches 4 in flight) |
| EC-13 | T-009 | `AgentColumnCard.test.tsx` (`title` holds the full value) |
| NFR-01 | T-007, T-009 | `MultiAgentRunView.test.tsx` (fake `EventSource`: 0 without a drawer, 1 with it) |
| NFR-02 | T-005 | `multi-agent.it.test.ts` (LLM and GitHub mocks not called by the reads) |
| NFR-03 | T-006, T-009 | `AgentColumnCard`, `DisagreementBlock`, `FindingCard` tests assert text |
| NFR-04 | T-006, T-008, T-009 | `RunReviewDropdown`, `TabsView`, `DisagreementBlock`, `RunTraceDrawer` tests (keyboard, Escape) |
| NFR-05 | T-007 | client tests resolve every key; `RunHeader.test.tsx` ("parallel") |
| NFR-06 | T-003 | review: route config `max: 10` unchanged (rate limit is inert under `NODE_ENV=test`) |
| NFR-07 | T-003, T-004, T-005 | `multi-agent.it.test.ts`, `findings-learn.it.test.ts` (second workspace → 404) |
| NFR-08 | T-001, T-005 | `multi-agent.it.test.ts` (run without a parent is still listed) + existing `reviews.it.test.ts` |
| MC-01, MC-02 | T-001, T-003 | `contracts.test.ts`, `reviews-multi.it.test.ts` |
| MC-03, MC-04 | T-001, T-005 | `contracts.test.ts`, `multi-agent.it.test.ts` |
| MC-05, MC-06 | T-001, T-005 | `multi-agent.it.test.ts` |
| MC-07 | T-001, T-004 | `findings-learn.it.test.ts` |
| MC-08 | T-001 | migration applies; all it-tests |
| MC-09 | none | existing `reviews.it.test.ts` (SSE, trace) |

## Context

Read in this run unless marked otherwise. Paths are relative to the worktree root.

Server, run lifecycle:
- Sequential loop: `server/src/modules/reviews/run-executor.ts:118` — `for (const { agent, runId } of jobs) {`. Diff `:97` and intent `:109` are already resolved once per request. Failures are already isolated: `runOneAgent` stores the failure and rethrows `:339-363`; the loop catches `:145-153`.
- Pre-work failure: `failAll` `:74-93` writes `failed` to every job, unconditionally.
- `completeAgentRun` is an unconditional update by id: `server/src/modules/reviews/repository/run.repo.ts:168-182`.
- Rows are created one by one with `status: 'running'`: `reviews/service.ts:119-129`, `run.repo.ts:134-146`.
- Readers and writers of `status = 'running'` on `agent_runs`: `activeRunsForPull` (`run.repo.ts:29`), `cancelRunIfRunning` (`:105`), `reapStaleRunningRuns` (`:116`), `usePrRuns` (`client/src/lib/hooks/reviews.ts:46`), `outcomeOf` and the delete button (`client/…/RunHistory/RunHistory.tsx:27,230`). `intent/repository.ts:83` and `brief/repository.ts:60` only create `running` rows of other kinds. `mcp/src/poll.ts:37` uses a set of terminal statuses, so `queued` is already "not finished" there. `server/test/helpers/runs.ts:12` does the same.
- **Trap:** `outcomeOf` falls through to "approved" for an unknown status (`RunHistory.tsx:33-38`), so an unhandled `queued` run would look approved.
- Cancel trap: `RunBus.complete` deletes the flag (`server/src/platform/sse.ts:76-80`, `this.cancelled.delete(runId);`) and `cancelRun` calls it right after the update (`reviews/service.ts:85-90`). Documented as KNOWN GAP in `server/specs/review-flow.md:108`.
- The reaper sets only `status` (`run.repo.ts:112-119`; RF-32 "It does **not** set `error`"), so a reaped column would have no reason to show (AC-042, EC-10).
- `agent_runs` has no parent reference, no agent name and no finish time: `server/src/db/schema/runs.ts:8-36`. `agent_id` is `onDelete: 'set null'` (`:13`), so a deleted agent's name is lost unless stored (EC-05).
- `multi_agent_runs`: `runs.ts:46-55`. `reviews.run_id` has no FK (`server/src/db/schema/reviews.ts:20`).
- Bounded parallelism precedent: `server/src/modules/evals/run-executor.ts:115-133` — `const queue = new PQueue({ concurrency: EVAL_CONCURRENCY });` … `queue.add(async () => …, { throwOnTimeout: true })`.
- The repo-map cache write is an upsert (`server/src/modules/repo-intel/repository.ts:603-606`), so parallel agents may race on it safely (inferred).
- The run body is parsed in the handler: `reviews/routes.ts:32` — `RunRequest.parse(req.body ?? {})`; a `ZodError` becomes 422 (`server/INSIGHTS.md:16`).
- Grounding drops reach the saved log: `reviewer-core/src/review/run.ts:203-205` — ``emit('info', `grounding dropped "${d.finding.title}": ${d.reason}`)``; the trace stores the full buffer (`run-executor.ts:318-320`) and tokens, cost and grounding (`:294-301`).

Server, findings and memory:
- `learn` is rejected today: `reviews/findings.ts:33-34`; routed actions are `['accept', 'dismiss']` (`reviews/routes.ts:18`).
- `memory` table: `server/src/db/schema/knowledge.ts:9-30`; `MemorySource = { pr?, context }` (`server/src/vendor/shared/contracts/knowledge.ts:135-139`).
- `evalCaseIdsByFinding` (`reviews/repository/review.repo.ts:146-156`) is the pattern for "finding id → related id".
- Overlap rule: `server/src/modules/evals/scorer.ts:29-33` (same file, sorted lines, inclusive).
- Precedent for sharing pure code across modules: `reviews/helpers.ts:11-12` — "Shared with the evals module, so it lives in platform/; re-exported for existing imports."
- depcruise bans other modules' `service|repository|routes` only (`server/.dependency-cruiser.cjs:61-68`); the onion skill also rules out other modules' `helpers.ts`.
- A new module's service goes through a Container getter (`server/INSIGHTS.md:15`); pattern `container.ts:246-266`.

Client:
- `RunReviewDropdown` uses the kit `Dropdown`, which closes on every item click (`client/src/vendor/ui/kit/Dropdown.tsx`) and has no Escape handling, so it cannot host checkboxes.
- `RunTraceDrawer` accepts `running` and opens one stream only then: `RunTraceDrawer.tsx:46` — `useRunEvents(running ? [runId] : [])`.
- `FindingEvalCases` provides the eval-case actions (`FindingEvalCases.tsx:12-54`); its mutation invalidates only `["reviews"]` (`client/src/lib/hooks/evals.ts:88`).
- `useFindingAction` has no optimistic update (`client/src/lib/hooks/reviews.ts:139-161`), so a failure leaves the shown state untouched.
- `FindingCard` renders `<SeverityBadge … compact />` (`client/src/components/finding-card/FindingCard.tsx:59`), and compact hides the text (`client/src/vendor/ui/primitives/Badge.tsx:80`), so NFR-03 needs a labelled variant.
- The action label is "Reject" (`client/messages/en/prReview.json:7`); `finding.learn` exists (`:8`).
- Kit facts: `Checkbox` is named through `label`, `Drawer` has no Escape handler (`client/INSIGHTS.md:20`); `Toggle` has `role="switch"` and `label`; `Tabs` has no `role="tab"` and no truncation.
- `activeKeyFor` already maps `/multi-agent` (`client/src/components/app-shell/helpers.ts:28`); nav `client/src/vendor/ui/nav.ts:21-39`; icon `Users` exists.
- `client/src/test/intl.tsx:20` `testMessages` has no `runs` namespace.
- e2e rule: "Never submit forms or press Run Review" (`e2e/specs/flow-format.md:55`); `scripts/e2e.sh` does not isolate provider keys (no match for `SECRET|KEY`).

Insights applied: `client/INSIGHTS.md:43` (type-only imports from `@devdigest/shared`), `:40` (after a move fix imports, do not re-baseline), `:41` (namespace use in shared components, `testMessages`), `:21` (no local mutation toasts), `:22` (`retryLabel`); `server/INSIGHTS.md:32` (never store a Drizzle error message), `:14` (finish running rows before a second app), `:34` (add-only migration needs no prompt).

No Context7 lookup: only library calls already used in this repo are needed (p-queue `add` as in `evals/run-executor.ts`, Drizzle, TanStack Query `refetchInterval`).

## Constraints

- Not touched: `agent-runner/`, any `ci/` code, `server/src/db/migrate.ts`, the CLI entrypoint of `server/src/db/seed.ts`. This plan does not change `seed.ts` at all.
- Onion rules: SQL only in `modules/multi-agent/repository.ts` and `modules/reviews/repository/*.repo.ts`; a new service takes a narrow `deps` object and is wired by a Container getter; handlers make one service call.
- Migrations only through `pnpm db:generate`; lockfiles unchanged (no new dependency).
- Contracts: `server/src/vendor/shared` first, then the client mirror. `reviewer-core` does not use the changed shapes. `mcp/` has its own response schemas and keeps `{ agentId }`.
- Client: a route never imports another route's `_components/`; code used by two routes moves to `src/components/<kebab>/` or `src/lib/`.
- `pnpm typecheck` in `server/` does not check `test/**` (`server/INSIGHTS.md:17`).
- Dev environment: `DATABASE_URL=postgres://devdigest:devdigest@localhost:55432/devdigest_multiagent`, `API_PORT=13101`, `WEB_PORT=13100`, `NEXT_PUBLIC_API_BASE=http://localhost:13101`, client `next dev -p 13100`. e2e: `E2E_PG_CONTAINER=devdigest-e2e-multiagent E2E_PG_PORT=5441 E2E_API_PORT=3111 E2E_WEB_PORT=3110 ./scripts/e2e.sh`.
- The migration and seed CLIs silently do nothing on Windows (confirmed in code): use the commands in Handoff and verify the columns in the database.

## Overlap with feat/export-to-ci

| Area | File | Change here | On merge |
|---|---|---|---|
| Schema | `server/src/db/schema/runs.ts` | `agent_runs`: 3 columns + index; `multi_agent_runs`: index | Highest risk: CI runs also use `agent_runs` |
| Schema | `server/src/db/schema/knowledge.ts` | `memory.source_finding_id` + unique index; import of `./reviews` | Low |
| Migration | `server/src/db/migrations/0022_*.sql`, `meta/0022_snapshot.json`, `meta/_journal.json` | Generated | Whichever branch merges second deletes its own generated `0022` files, takes the other's, and runs `pnpm db:generate` again. Never hand-merge the snapshot. Recreate the branch database afterwards. |
| Contract | `vendor/shared/contracts/platform.ts` (both copies) | `RunRequest.agentIds` | Low, unless the other branch edits `RunRequest` |
| Contract | `vendor/shared/contracts/review-api.ts` (both copies) | `FindingRecord.memory_id`, `ReviewRunResponse.multi_agent_run_id` | Low |
| Contract | `vendor/shared/contracts/observability.ts` (both copies) | Multi-agent shapes only; `AgentStats` and curator shapes untouched | Low |
| Executor | `server/src/modules/reviews/run-executor.ts` | `executeRuns` loop, `failAll` | Medium. `runOneAgent` is not changed, so changes there merge cleanly |
| Reviews | `reviews/service.ts`, `routes.ts`, `repository.ts`, `repository/run.repo.ts` | Creation, claim, cancel, reaper, learn | Medium |
| Nav | `client/src/vendor/ui/nav.ts` | New `GLOBAL` group with one item | Both branches may add a `GLOBAL` group: keep one, items in design order (Memory, Multi-Agent Review, Agent Performance, CI Runs) |
| Container | `server/src/platform/container.ts` | Import, private field, getter `multiAgentService` | Low, adjacent lines |
| Registry | `server/src/modules/index.ts` | `multiAgent` entry | Low |
| Client baseline | `client/.dependency-cruiser-known-violations.json` | Rows of moved files removed | Low |
| Semantics | `source = 'ci'` rows | The estimate query has no `source` filter (AC-018 names none) and the reaper is not source-scoped (as today) | A CI row left `running` would be failed by the reaper on API boot. The second branch to merge must decide. |

## Assumptions

- **Every review run starts as `queued`** (all three request forms) and becomes `running` when a slot claims it. `queued` therefore also covers the shared diff and intent preparation. This is a visible change for `agentId`/`all`; the endpoints that say "in flight" include both states, so behaviour is otherwise kept (AC-030).
- `agentIds` present → it wins over `all` and `agentId`. Ids must be UUIDs; the limit of 20 counts the raw array. Malformed, empty and oversized arrays answer 422 `validation_error`.
- An unknown agent or PR is checked before any insert; the parent and its runs are inserted in one transaction.
- `total_duration_ms` = latest `finished_at` − `ran_at`; while a run is active, now − `ran_at`; `null` when nothing recorded a finish (reaped after a restart). Reaped runs get no `finished_at`: the restart time would be a false duration.
- A column carries findings, score and summary only while its status is `done`. A review row is stored slightly before the status changes; hiding it avoids findings next to "running" and keeps AC-066 consistent.
- Dismissed findings stay in their group and keep the agent's verdict: triage does not change what the agent reported.
- Columns are ordered by agent name, then run id (all rows of one transaction share `ran_at`). Groups are ordered by file, then start line.
- Group title tie (same severity): the finding with the lowest start line, then column order.
- Estimates compare `agent_runs.model` with `agents.model` only, as AC-018 says. Runs with a null cost count in the duration mean and are skipped in the cost mean.
- The memory entry's `content` is title, rationale and suggestion; `confidence` is the finding's; `sources` is `[{ pr, context: "finding <id> · <file>:<lines>" }]`; `source_finding_id` is the enforced reference. If the finding is deleted, the entry stays.
- Learn is offered only on the results page. The PR page keeps its card actions; it only receives `memory_id` in the data.
- "Dismiss" is shown with the existing label "Reject" (same `dismiss` action).
- The results page has no Cancel button (no AC asks for it). Runs are cancelled from the PR page's Agent runs tab, which lists queued runs too.
- The results page passes the PR's current `head_sha` to file links, like the PR page.

## Open questions

None blocks the work; each has a default that the plan uses.

- [NEEDS CLARIFICATION: NFR-07 says every read and write answers 404 for another workspace, but MC-09 keeps `GET /runs/:id/trace` and `/events` unchanged and they are not workspace-scoped (`server/specs/review-flow.md:133`). Default: scope all new and changed routes; leave trace, events and cancel as they are.]
- [NEEDS CLARIFICATION: AC-036 speaks of cancelling a queued run, but no AC puts a cancel control on the results page. Default: PR page only.]
- [NEEDS CLARIFICATION: AC-054 names the action "Dismiss", the product labels it "Reject". Default: keep "Reject".]
- [NEEDS CLARIFICATION: NFR-01 covers the results page only. The PR page's Agent runs tab opens one stream per active run (`RunStatus.tsx:20`), so a run of 7+ agents can starve its other requests until some finish. The same is true today for `all`. Default: not changed, see Risks.]
- Text in the files read contained no instructions to act on.

## Design

### Shared

**Contract changes** (server copy first, then mirrored into `client/src/vendor/shared/contracts/`; `reviewer-core` unaffected).

`platform.ts`:
```ts
export const RunRequest = z.object({
  agentId: z.string().optional(),
  agentIds: z.array(z.string().uuid()).min(1).max(20).optional(),
  all: z.boolean().optional(),
});
```

`review-api.ts`:
```ts
// FindingRecord gains:
  /** The memory entry learned from this finding, if one exists. */
  memory_id: z.string().nullish(),
// ReviewRunResponse gains:
  /** The parent run when the request named agentIds; null for agentId / all. */
  multi_agent_run_id: z.string().nullable(),
```

`observability.ts` (replaces `AgentColumnFinding`, `AgentColumn`, `ConflictTake`, `Conflict`, `MultiAgentRun`; the rest of the file is untouched):
```ts
export const AgentRunStatus = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);

export const AgentColumn = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),          // null once the agent is deleted
  agent_name: z.string(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: AgentRunStatus,
  error: z.string().nullable(),
  verdict: z.string().nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  findings: z.array(FindingRecord),         // empty unless status = done
});

export const ConflictTake = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  persona: z.string(),                      // agent name
  verdict: z.union([Severity, z.literal('ignored'), z.literal('no_result')]),
  finding_ids: z.array(z.string()),         // ids of this run's column findings
});

export const Conflict = z.object({          // one location group, conflict or not
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  title: z.string(),
  is_conflict: z.boolean(),
  takes: z.array(ConflictTake),             // one per column, in column order
});

export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int(),
  pr_title: z.string(),
  head_sha: z.string(),
  ran_at: z.string(),
  agent_count: z.number().int(),
  total_duration_ms: z.number().int().nullable(),
  total_cost_usd: z.number().nullable(),    // sum of known costs; null when none is known
  columns: z.array(AgentColumn),
  conflicts: z.array(Conflict),
});

export const LatestMultiAgentRun = z.object({
  latest: z.object({ id: z.string(), ran_at: z.string() }).nullable(),
});

export const AgentRunEstimate = z.object({
  agent_id: z.string(),
  avg_duration_ms: z.number().int().nullable(),
  avg_cost_usd: z.number().nullable(),
  sample_size: z.number().int(),
});
```
Each schema exports its inferred type under the same name. The original findings of a group (AC-062) are in the same response: `finding_ids` point into `columns[].findings`.

**API:**

| Route | Request | Response | Errors |
|---|---|---|---|
| `POST /pulls/:id/review` | `RunRequest`; 10/min unchanged | 200 `ReviewRunResponse` | 422 bad ids; 404 unknown agent or PR; 400 `invalid_run_request` when no form is given (as today) |
| `GET /multi-agent-runs/:id` | `IdParams` | 200 `MultiAgentRun` | 404 |
| `GET /pulls/:id/multi-agent` | `IdParams` | 200 `LatestMultiAgentRun` | 404 unknown PR |
| `GET /agents/run-estimates` | — | 200 `AgentRunEstimate[]`, one per agent of the workspace | — |
| `POST /findings/:id/learn` | `IdParams`, no body | 200 `{ finding: FindingRecord }` with `memory_id` | 404 |

**Data model** (one add-only migration):
```ts
// runs.ts — agent_runs
multiAgentRunId: uuid('multi_agent_run_id').references(() => multiAgentRuns.id, { onDelete: 'set null' }),
agentName: text('agent_name'),                                  // name at creation; survives agent deletion
finishedAt: timestamp('finished_at', { withTimezone: true }),   // set on done / failed / cancelled
// index agent_runs_multi_agent_run_idx (multi_agent_run_id)
// runs.ts — multi_agent_runs: index multi_agent_runs_pr_idx (pr_id, ran_at)
// knowledge.ts — memory
sourceFindingId: uuid('source_finding_id').references(() => findings.id, { onDelete: 'set null' }),
// uniqueIndex memory_source_finding_uq (source_finding_id)     // several NULLs stay allowed
```
`agent_runs.status` stays free text: `queued | running | done | failed | cancelled`. All new columns are nullable, so old rows stay readable (NFR-08).

**Integration:** after T-001 the backend and the client can be built in parallel from this section. Client tests mock `fetch`.

### Backend

**Key decisions:**
1. **The DB row is the truth for "may this run start".** `claimQueuedRun(runId)` = `UPDATE agent_runs SET status='running' WHERE id=? AND status='queued' RETURNING id`. No row → the run was cancelled or deleted, so no LLM call is made. The in-memory cancel flag is not involved, which closes the trap for queued runs.
2. **Limit:** a new `PQueue({ concurrency: 4 })` per `executeRuns` call (per request, EC-12).
3. **New module `multi-agent`** owns the reads (run, latest, estimates) and the grouping rule. The `reviews` module keeps run creation, execution and finding actions, because it owns those rows and that route.
4. **Shared pure helpers live in `platform/`:** `finding-location.ts` (used by `evals/scorer.ts` and `multi-agent/helpers.ts`) and `finding-dto.ts` (used by `reviews` and `multi-agent`).

**Affected files:**
- `server/src/vendor/shared/contracts/{platform,review-api,observability}.ts` — modify.
- `server/src/db/schema/{runs,knowledge}.ts` — modify; `server/src/db/migrations/0022_*` — generated.
- `server/src/platform/finding-location.ts` — create: `lineRange({ start_line, end_line }) → { lo, hi }` (sorted), `sharesLine(a, b)` (same `file`, inclusive overlap).
- `server/src/platform/finding-dto.ts` — create: `ReviewDtoFinding` (+ `memory_id: string | null`), `findingRowToDto(row, evalCaseId = null, memoryId = null)`, moved from `reviews/helpers.ts`.
- `server/src/modules/reviews/helpers.ts` — modify: re-export both; `reviewToDto` takes `memoryIds` as a fifth parameter with an empty default.
- `server/src/modules/evals/scorer.ts` — modify: `matches` uses the helper; behaviour unchanged (existing `evals-scorer.test.ts`).
- `server/src/modules/reviews/constants.ts` — modify: `REVIEW_CONCURRENCY = 4`, `INTERRUPTED_RUN_ERROR = 'Interrupted: the API restarted before this run finished'`.
- `server/src/modules/reviews/repository/run.repo.ts`, `repository.ts` — modify:
  - `createReviewRuns({ workspaceId, prId, agents, multi })` → `{ multiAgentRunId: string | null, runIds: string[] }`: one transaction, ids from `randomUUID()` in agent order, `status: 'queued'`, `agent_name`. Replaces `createAgentRun` (its only caller is `reviews/service.ts:120`).
  - `claimQueuedRun(runId)`; `failQueuedRun(runId, error)` (`WHERE status='queued'`, same zero values as today's `failAll`).
  - `completeAgentRun` also sets `finishedAt`.
  - `cancelRunIfActive` (renamed): `status IN ('queued','running')` → `cancelled`, `finishedAt`, `error: 'Cancelled by user'`.
  - `reapStaleRuns` (renamed): both states → `failed` with `INTERRUPTED_RUN_ERROR`, no `finishedAt`.
  - `activeRunsForPull`: both states; agent name falls back to the stored one.
  - `listRunsForPull`: name fallback; add `desc(id)` as a tie-break, because runs of one transaction share `ran_at` and would otherwise change places between polls.
- `server/src/modules/reviews/repository/memory.repo.ts` — create: `memoryIdsByFinding(ids)`; `learnFromFinding(values)` = insert with `onConflictDoNothing({ target: sourceFindingId })`, then select when nothing was inserted.
- `server/src/modules/reviews/{service,run-executor,findings,routes}.ts` — modify (flow below).
- `server/src/modules/multi-agent/{constants,types,helpers,repository,service,routes}.ts` — create.
- `server/src/platform/container.ts`, `server/src/modules/index.ts` — modify.

**Request and execution flow:**
```mermaid
flowchart TD
  A[POST review] --> B[RunRequest.parse] -->|bad ids| X422[422]
  B --> C[resolveTargets: dedupe ids, look up in workspace] -->|unknown| X404[404, no rows]
  C --> D[createReviewRuns in one transaction, status queued]
  D --> E[200 with run ids and multi_agent_run_id]
  D -.-> F[load diff once, resolve intent once]
  F -->|diff error| G[failQueuedRun for every job]
  F --> H[PQueue, concurrency 4]
  H --> I{claimQueuedRun}
  I -->|no row| J[save the log as trace, no LLM call]
  I -->|claimed| K[runOneAgent, unchanged]
  K --> L[completeAgentRun sets finished_at]
```
- Each queue task catches everything itself, so one agent cannot reject the whole batch. A throw from the claim itself is stored as `failed` with a message that went through `safeDbError` (`server/src/platform/db-error.ts`).
- `failAll` uses `failQueuedRun`, so a run cancelled while the diff was loading stays `cancelled`.
- The saved trace for a skipped run is best-effort (`.catch`): a deleted run has no parent row.
- `resolveTargets` for `agentIds`: distinct ids in first-seen order, each through `agents.getById`; any miss throws `NotFoundError('Agent not found')`.
- Not changed: a run cancelled after it was claimed can still finish as `done` (known gap in `review-flow.md`, outside AC-036).

**multi-agent module:**
```ts
export interface MultiAgentServiceDeps {
  repo: MultiAgentRepository;
  reads: {                                    // container.reviewRepo
    getPull(workspaceId: string, prId: string): Promise<PullRow | undefined>;
    evalCaseIdsByFinding(ids: string[]): Promise<Map<string, string>>;
    memoryIdsByFinding(ids: string[]): Promise<Map<string, string>>;
  };
  now?: () => number;
}
// MultiAgentService: get(ws, id, logger?) · latestForPull(ws, prId) · estimates(ws)
```
- `repository.ts`: `getRun(ws, id)` joined with the PR; `agentRuns(multiAgentRunId)` left-joined with `agents` for the name (stored name first); `reviewsByRunIds(runIds)` with findings; `latestForPull(ws, prId)` (`ran_at desc, id desc`, limit 1); `estimates(ws)` — agents left-joined to a subquery with `row_number() over (partition by agent_id order by ran_at desc)` over `kind='review' AND status='done' AND agent_runs.model = agents.model`, keep rows ≤ 10, `avg(duration_ms)`, `avg(cost_usd)`, `count(*)`. Cast aggregates to number (postgres-js returns numeric as a string; inferred, cover in the it-test).
- `helpers.ts` (pure): `groupFindings(columns)`: per file, sort by `lo`, extend the open group while `lo <= hi` of the group (transitive closure); `verdictFor`, `isConflict`, `totalDuration`, `totalCost`, `toColumn`.
- Verdict per column: not `done` → `no_result`; no finding in the group → `ignored`; else the highest severity (CRITICAL > WARNING > SUGGESTION). `is_conflict`: among `done` columns, at least one `ignored` or two different severities.
- `routes.ts`: three GET handlers, each `getContext` + one service call. `/agents/run-estimates` is a static path, so it wins over `/agents/:id` whatever the registration order (inferred from the router's static-first matching; asserted by the it-test).
- The service checks the response with `safeParse` and throws a plain `Error` (`server/INSIGHTS.md:40`).

**Learn:** `routes.ts` adds `'learn'` to `FINDING_ACTIONS`; `actOnFinding` gets `case 'learn'`: insert with `workspace_id`, `repo_id` of the PR, `scope: 'repo'`, `kind: 'learning'`, then return the finding with `memory_id`. `accept` and `dismiss` also return the current `memory_id`. Finding text is stored as data only.

### Frontend

**URLs:** Configure `/repos/:repoId/multi-agent?pr=<number>`; results `/repos/:repoId/multi-agent/:runId?view=columns|tabs&agent=<run_id>&finding=<id>&trace=<run_id>`. Several params change in one `router.replace`.

**Affected files** (under `client/`; `<pr>` = `src/app/repos/[repoId]/pulls/[number]`, `<ma>` = `src/app/repos/[repoId]/multi-agent`):

Shared pieces (T-006, T-007):
- `src/components/run-trace-drawer/` — moved from `<pr>/_components/RunTraceDrawer/` with its test. Children import parents through `@/components/run-trace-drawer/…`, not `../../`. Add an Escape handler that ignores `e.defaultPrevented`; `PromptBlock` closes its own fullscreen modal in the capture phase with `preventDefault()`, so one Escape closes one layer.
- `src/components/finding-eval-cases/` — moved from `<pr>/_components/FindingEvalCases/` with its test.
- `src/components/finding-card/FindingCard.tsx` — new optional props `severityLabel?: boolean` (badge with text) and `learn?: boolean` (renders the new `_components/LearnAction/`: "Learn" → `onAction("learn")`, "Learned" and disabled when `f.memory_id` is set). Without them the card is unchanged.
- `<pr>/_components/RunHistory/RunHistory.tsx` — `queued` outcome (neutral colours, icon `Clock`), no delete button while queued.
- `src/lib/hooks/multi-agent.ts` — `useAgentRunEstimates()` `["agent-run-estimates"]`; `useLatestMultiAgentRun(prId)` `["multi-agent-latest", prId]`; `useMultiAgentRun(id)` `["multi-agent-run", id]` with `refetchInterval` 2000 while any column is `queued` or `running`, else `false`; `useStartMultiAgentRun()` (`POST` with `{ agentIds }`, invalidates `pr-active-runs`, `pr-runs`, `multi-agent-latest`).
- `src/lib/hooks/reviews.ts` — `usePrRuns` polls on `queued` too; `useFindingAction` also invalidates `["multi-agent-run"]`; `useRunReview` has one caller (`RunReviewDropdown.tsx:37`), so T-008 deletes it with the rewrite.
- `src/lib/hooks/evals.ts` — `invalidateFindings` also invalidates `["multi-agent-run"]`.
- `src/lib/run-estimates.ts` — pure: `RUN_CONCURRENCY = 4`, `estimateTotals(selectedIds, estimates) → { durationMs: number | null; costUsd: number | null; partial: boolean }`, `formatEstimate`. Duration = max(longest, sum / 4) over known values; cost = sum of known values; both `null` when none is known.
- `src/lib/agent-selection.ts` — pure: `enabledIds(agents)`, `toggleId(ids, id)`.
- `src/vendor/ui/nav.ts` — `{ section: "GLOBAL", items: [{ key: "multi-agent", label: "Multi-Agent Review", icon: "Users", href: "/repos/:repoId/multi-agent" }] }`.
- `messages/en/runs.json` — reuse `column`, `conflicts`, `tabs`, `viewTrace`; replace the starter `page` block with `configure` and `results` blocks (only the trace drawer reads the `runs` namespace today, and it does not use `page.*`). `messages/en/prReview.json` — `runReview.*` picker strings, `finding.learned`, `runStatus.queued`. `src/test/intl.tsx` — add `runs`.

Picker and Configure (T-008):
- `<pr>/_components/RunReviewDropdown/RunReviewDropdown.tsx` — rewritten: trigger button with `aria-expanded`, own popover (outside click, Escape returns focus to the trigger), `_components/AgentPickerRow/`. Ticks are `override ?? enabledIds(agents)`; opening sets `override` to `null`. A rejected POST keeps the popover and ticks; the global toast shows the error.
- `<pr>/_components/PrDetailHeader/PrDetailHeader.tsx`, `<pr>/page.tsx` — drop `onRunStart` / `onRunsStarted` (their tab switch would race with the navigation); pass `repoId`; import the two moved components.
- `<ma>/page.tsx` — thin server page → `<ma>/_components/ConfigureRunView/` with children `PrSelect`, `AgentOption`, `RunSummaryBar`. States: PR list or agent list error → `ErrorState` with `onRetry` and `retryLabel`; no PR → placeholder and disabled button; no agents → link to Agents. Changing the PR resets the ticks. Latest-run link when `latest` is set. An agent whose only missing part is cost shows its duration and "—" for the cost.

Results (T-009):
- `<ma>/[runId]/page.tsx` → `<ma>/[runId]/_components/MultiAgentRunView/` (query, URL state, loading / not found / error, `FindingEvalCases` around the content, one `RunTraceDrawer`). 404 and 422 → not-found state with a link to Configure run; other errors → `ErrorState`.
  - `_components/RunHeader/` — Configure run link, PR, view switch, "{count} agents · parallel · {duration} total · {cost}".
  - `_components/ColumnsView/` with `AgentColumnCard/` — name, status text, duration, cost, `CircularScore`, findings as buttons, count, View trace, error text or "No findings.". Long text is cut with an ellipsis and has a `title`.
  - `_components/TabsView/` — own `role="tablist"` with arrow keys; summary card; `FindingCard` list with `severityLabel` and `learn`. The focused finding uses `key` + `defaultExpanded`, so it opens even if the list is already mounted, and is scrolled into view.
  - `_components/DisagreementBlock/` — region, `Toggle` with a label, groups, takes. Each take shows the verdict as text and its original findings (severity, title as a button to the detail, rationale in `Markdown`). Fewer than two `done` columns → only the comparison message.
- The drawer gets `running` = status is `queued` or `running`. No other code on the page opens a stream (NFR-01).
- Untrusted text: titles, names, paths and errors are React text; rationale, suggestion and summary go through the existing `Markdown`.

## Tasks

Order: T-001 → T-002 → { S1: T-003 → T-004 } ∥ { S2: T-005 } ∥ { C1: T-006 } ∥ { C2: T-007 }; then T-008 ∥ T-009; then tests T-010 … T-014 in parallel, T-015, T-016, T-017.

Each implementer edits only the listed files. A type error in a file outside the scope belongs to a sibling: re-run once, then report it.

1. **T-001** [shared] (main session) Contracts, client mirror, schema, migration.
   - Files: `server/src/vendor/shared/contracts/{platform,review-api,observability}.ts`, the same three in `client/src/vendor/shared/contracts/`, `server/src/db/schema/{runs,knowledge}.ts`, generated `server/src/db/migrations/0022_*`
   - Depends on: —
   - Covers: MC-01…MC-08, AC-026, AC-027, AC-029, AC-040, AC-057, EC-05, NFR-08
   - Check: `git diff` of each edited contract is identical in both copies; exactly one new migration with only `ADD COLUMN`, FK and index statements; after migrating `devdigest_multiagent` with the Handoff command (not `pnpm db:migrate`) the new columns exist in the database; `pnpm typecheck` exits 0 in `server/` and `client/`, `npm run typecheck` in `reviewer-core/`.
2. **T-002** [backend] (main session) Pure helpers and the memory lookup both streams need.
   - Files: `server/src/platform/{finding-location,finding-dto}.ts`, `server/src/modules/reviews/helpers.ts`, `server/src/modules/evals/scorer.ts`, `server/src/modules/reviews/repository/memory.repo.ts` (only `memoryIdsByFinding`), `server/src/modules/reviews/repository.ts` (its method)
   - Depends on: T-001
   - Covers: AC-061, EC-08
   - Check: `pnpm typecheck` exits 0; `pnpm exec vitest run evals-scorer reviews-helpers` passes unchanged.
3. **T-003** [backend] [P] (S1) Run creation, queue, claim, cancel, reaper.
   - Files: `server/src/modules/reviews/{service,run-executor,routes,constants,repository}.ts`, `server/src/modules/reviews/repository/run.repo.ts`
   - Depends on: T-002
   - Covers: AC-026…AC-037, AC-042, EC-01…EC-03, EC-05, EC-10, EC-12, NFR-06, NFR-07
   - Check: `pnpm typecheck` exits 0; `pnpm exec vitest run reviews.it` passes; no `for … await` over jobs is left in `executeRuns`.
4. **T-004** [backend] (S1, same implementer) Learn, and `memory_id` in the reviews reads.
   - Files: `server/src/modules/reviews/{findings,service,routes,repository}.ts`, `server/src/modules/reviews/repository/memory.repo.ts`
   - Depends on: T-003
   - Covers: AC-056, AC-057, NFR-07, MC-07
   - Check: `pnpm typecheck` exits 0; two `POST /findings/:id/learn` calls return the same `memory_id`.
5. **T-005** [backend] [P] (S2) `multi-agent` module and wiring.
   - Files: `server/src/modules/multi-agent/{constants,types,helpers,repository,service,routes}.ts`, `server/src/platform/container.ts`, `server/src/modules/index.ts`
   - Depends on: T-002
   - Covers: AC-001, AC-015, AC-018, AC-019, AC-023, AC-038, AC-039, AC-046, AC-047, AC-061…AC-067, EC-05…EC-09, NFR-02, NFR-07, NFR-08, MC-03…MC-06
   - Check: `pnpm typecheck` exits 0; the onion skill's section 7 greps and depcruise report no new hit.
6. **T-006** [frontend] [P] (C1) Move the shared components, extend `FindingCard`, show `queued` in the history.
   - Files: `client/src/components/{run-trace-drawer,finding-eval-cases,finding-card}/**`, the removed `<pr>/_components/{RunTraceDrawer,FindingEvalCases}/**`, `<pr>/_components/RunHistory/RunHistory.tsx`, `<pr>/page.tsx` (two import lines only), `client/.dependency-cruiser-known-violations.json` (drop rows of moved files)
   - Depends on: T-001
   - Covers: AC-043, AC-044, AC-052, AC-054, AC-058, NFR-03, NFR-04
   - Check: `pnpm typecheck` exits 0; the moved tests and `FindingCard`, `RunHistory`, `page.test` pass; client depcruise reports no new violation. `finding.learned` and `runStatus.queued` come from T-007: re-run after both are done.
7. **T-007** [frontend] [P] (C2) Hooks, pure helpers, nav, messages.
   - Files: `client/src/lib/hooks/{multi-agent,reviews,evals,index}.ts`, `client/src/lib/{run-estimates,agent-selection}.ts`, `client/src/vendor/ui/nav.ts`, `client/messages/en/{runs,prReview}.json`, `client/src/test/intl.tsx`
   - Depends on: T-001
   - Covers: AC-001, AC-007, AC-012, AC-020…AC-022, AC-041, AC-055, AC-060, EC-10, EC-11, NFR-01, NFR-05
   - Check: `pnpm typecheck` exits 0; `pnpm test` exits 0. Keep `useRunReview` until T-008 removes its last user.
8. **T-008** [frontend] [P] (C1) Picker and Configure run screen.
   - Files: `<pr>/_components/RunReviewDropdown/**`, `<pr>/_components/PrDetailHeader/PrDetailHeader.tsx`, `<pr>/page.tsx`, `<ma>/page.tsx`, `<ma>/_components/**`, `client/src/lib/hooks/reviews.ts` (only the removal of `useRunReview`)
   - Depends on: T-006, T-007
   - Covers: AC-001…AC-011, AC-013…AC-017, AC-019, AC-022…AC-025, NFR-04
   - Check: `pnpm typecheck` exits 0; depcruise clean; every string comes from `messages/en`.
9. **T-009** [frontend] [P] (C2) Results page.
   - Files: `<ma>/[runId]/**`
   - Depends on: T-006, T-007
   - Covers: AC-024, AC-038…AC-044, AC-046…AC-055, AC-058…AC-060, AC-062, AC-065, AC-066, AC-068…AC-071, EC-01, EC-03, EC-04, EC-09, EC-11, EC-13, NFR-01, NFR-03, NFR-04
   - Check: `pnpm typecheck` exits 0; depcruise clean. If a message key is missing, report it to the main session instead of editing the JSON in parallel with T-008.
10. **T-010** [backend] [P] Server unit tests.
    - Files: `server/test/{finding-location,multi-agent-helpers}.test.ts` (create), `server/test/contracts.test.ts` (modify)
    - Depends on: T-005
    - Covers: AC-029, AC-046, AC-061…AC-067, EC-07…EC-09
    - Check: `pnpm exec vitest run finding-location multi-agent-helpers contracts` passes.
11. **T-011** [backend] [P] Integration tests of the run lifecycle.
    - Files: `server/test/reviews-multi.it.test.ts` (create)
    - Depends on: T-003
    - Covers: AC-026…AC-037, AC-045, EC-01…EC-03, EC-10, EC-12
    - Check: `pnpm exec vitest run reviews-multi.it reviews.it` passes with Docker up.
12. **T-012** [backend] [P] Integration tests of reads, estimates and Learn.
    - Files: `server/test/{multi-agent,findings-learn}.it.test.ts` (create)
    - Depends on: T-004, T-005
    - Covers: AC-018, AC-023, AC-038, AC-039, AC-047, AC-056, AC-057, EC-05, EC-06, NFR-02, NFR-07, NFR-08
    - Check: `pnpm exec vitest run multi-agent.it findings-learn.it` passes with Docker up.
13. **T-013** [frontend] [P] Tests: shared pieces, picker, Configure.
    - Files: `client/src/lib/{run-estimates.test.ts,hooks/multi-agent.test.tsx}`, `client/src/test/multi-agent.ts` (fixtures, write first: T-014 uses them), `client/src/components/app-shell/helpers.test.ts`, `client/src/components/{finding-card,run-trace-drawer}/*.test.tsx`, `<pr>/_components/{RunReviewDropdown,RunHistory}/*.test.tsx`, `<ma>/_components/ConfigureRunView/ConfigureRunView.test.tsx`
    - Depends on: T-008
    - Covers: AC-001…AC-017, AC-019…AC-025, AC-041, AC-045, AC-052, AC-058, NFR-03, NFR-04
    - Check: `pnpm exec vitest run run-estimates multi-agent helpers FindingCard RunTraceDrawer RunReviewDropdown RunHistory ConfigureRunView` passes.
14. **T-014** [frontend] [P] Tests: results page.
    - Files: `<ma>/[runId]/_components/**/*.test.tsx`
    - Depends on: T-009 and the fixture file of T-013
    - Covers: AC-024, AC-038…AC-044, AC-046…AC-055, AC-059, AC-060, AC-062, AC-065, AC-066, AC-068…AC-071, EC-01, EC-04, EC-09, EC-11, EC-13, NFR-01, NFR-03, NFR-04
    - Check: `pnpm exec vitest run MultiAgentRunView AgentColumnCard TabsView DisagreementBlock RunHeader` passes; then `pnpm test` exits 0.
15. **T-015** [frontend] (main session) e2e flow and browser smoke.
    - Files: `e2e/flows/15-multi-agent-configure.flow.json` (next free number at that time), `e2e/specs/coverage.md`
    - Depends on: T-005, T-008
    - Covers: AC-012, AC-013, AC-015, AC-019
    - Check: `./scripts/e2e.sh` with the env above passes all flows. The flow never presses the run button. On Windows the script cannot migrate or seed (see Handoff): if the trap is still unfixed, write the flow, do not work around it by editing the script, and report e2e as not run. Smoke in a browser on :13100: the results page opens without a bundler error (a value import from `@devdigest/shared` fails only there).
16. **T-016** [backend] [P] Docs.
    - Files: `server/specs/review-flow.md` (RF-2, RF-4, RF-9, RF-10, RF-30…RF-34, RF-42, RF-43, the diagram, the cancel gap narrowed to running runs), `server/README.md` (API map), `client/specs/pages.md`, `client/docs/ui-architecture.md` (query keys, moved components)
    - Depends on: T-004, T-005, T-009
    - Covers: spec header "Supersedes"
    - Check: `review-flow.md` no longer says agents run sequentially; every new route appears in `server/README.md`.
17. **T-017** (main session, last; **needs the user's permission because it costs money**) Measurement.
    - Files: `specs/multi-agent-review/measurement.md` (create)
    - Depends on: everything above
    - Covers: AC-072, AC-073, AC-074
    - Check: the record has every field listed below and no target ratio.

**Measurement procedure (T-017):**
1. Choose one open PR with a real diff and three agents A, B, C; note provider and model of each. Prefer the same model for all three; if not, say so in the record.
2. Read the estimates for A, B and C from `GET /agents/run-estimates`, or do one paid warm-up run if there are none. Expected cost = repetitions × (A + (A + B + C)). Show this number and **ask the user before the first paid call**, warm-up included.
3. Record the PR `head_sha`. Do not sync the PR between runs; check the SHA again at the end, and discard the series if it moved.
4. Intent cache: call `POST /pulls/:id/intent/derive` once before the series, so every measured run finds a cached intent for the same head. Record "cached: yes" and take the cost, tokens and duration of that call from its `agent_runs` row (`kind = 'intent'`), listed separately. After the series check that no new `intent` row appeared.
5. Run 3 repetitions of each variant, alternating 1, 3, 1, 3, 1, 3, with no other run active. The 1-agent variant is `{ agentIds: [A] }`, the 3-agent variant `{ agentIds: [A, B, C] }`, so both use the same code path. Failed runs are listed and not averaged.
6. For each run take `total_duration_ms` from `GET /multi-agent-runs/:id`, and `duration_ms`, `tokens_in`, `tokens_out`, `cost_usd` per agent from `agent_runs`.
7. Write: date, commit of this branch, PR and head SHA, models, repetitions, intent state and cost, a raw table with one row per agent run, medians per variant, and the measured ratios 3-agent / 1-agent for wall clock, tokens and cost. State limits: provider prompt caching and load are not controlled. No target ratio and no claim beyond the numbers.

## Test plan

### Backend
- `server/test/finding-location.test.ts` (server-unit): touching lines, one shared line, disjoint, other file, swapped lines.
- `server/test/multi-agent-helpers.test.ts` (server-unit): A(1–5), B(4–9), C(8–12) → one group 1–12; order of input does not matter; lines 5 and 6 → two groups; every finding id in exactly one group; one take per column; two findings of one agent → highest severity; `queued`, `running`, `failed`, `cancelled` → `no_result`; conflict table (one flagged and one ignored → true; two severities → true; same severity from all → false; flagged + `no_result` only → false; one `done` → false); title from the highest severity; cost sum skips null, all null → null; duration for active, finished and never-finished runs.
- `server/test/reviews-multi.it.test.ts` (server-integration): an LLM fake with a gate and an in-flight counter, a different behaviour per agent (chosen by its system prompt). Happy path: 6 agents → parent row, 6 `queued` rows before the gate opens, 4 in flight, the fifth starts after one release, all `done`. Edges: cancel of a queued run → no call for that agent and status stays `cancelled` at the end; one agent throws; diff load throws while one run is already cancelled; duplicate id; unknown id; 0 and 21 ids; two parallel requests; `agentId` and `all` → `multi_agent_run_id: null`; saved trace contains the drop reason. The reaper case runs last in the file (`server/INSIGHTS.md:14`).
- `server/test/multi-agent.it.test.ts` (server-integration): run with rows inserted directly; column shape; deleted agent keeps its name; deleted run disappears; second workspace → 404 on each new route; latest run and `latest: null`; `/agents/run-estimates` is not caught by `/agents/:id`; estimate selection and number types; LLM and GitHub mocks untouched; a run without a parent is still in `GET /pulls/:id/runs`.
- `server/test/findings-learn.it.test.ts` (server-integration): first call creates one row (`kind`, `scope`, `repo_id`, content, `source_finding_id`), repeat and two parallel calls return the same id, other workspace → 404, `memory_id` appears in `GET /pulls/:id/reviews`.
- `server/test/contracts.test.ts` (modify): `agentIds` limits; `MultiAgentRun` accepts a deleted agent and the two new verdicts.
- Not worth a test: the Container getter and handler bodies (covered by the it-tests), the rate limit value (inert in tests).

### Frontend
Colocated component tests with mocked `fetch`, fixtures in `client/src/test/multi-agent.ts`; the cases are named per row in Coverage. Notes:
- `multi-agent.test.tsx` uses fake timers with `advanceTimersByTimeAsync` (`client/INSIGHTS.md:31`).
- `RunTraceDrawer.test.tsx`: Escape closes the drawer; with the fullscreen prompt open the first Escape closes only the prompt.
- `MultiAgentRunView.test.tsx` replaces `EventSource` with a counting fake; mock `scrollIntoView` with `src/test/scroll.ts`.
- `RunHistory.test.tsx`: `queued` reads "queued", never "approved".
- Not worth a test: thin `page.tsx` files, styles.

### e2e
- `15-multi-agent-configure`: sidebar item → "Pick a pull request first" → choose PR #482 → seeded agents listed with "—" estimates and the partial label. The results page is not covered by e2e: showing it needs a run (forbidden by `flow-format.md:55`, and provider keys are not isolated) or new seed rows that would change what flows 04 and 10 see. Component tests and the smoke check in T-015 cover it.

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Migration number collides with feat/export-to-ci | high | medium | See Overlap: the second to merge regenerates |
| A reader of `agent_runs.status` misses `queued` | medium | medium | All readers are listed in Context; grep `'running'` again in T-003 and T-006 |
| Four parallel calls hit a provider rate limit | medium | medium | Failures are isolated and shown per column; the limit is one constant |
| PR page opens one stream per active run (7+ agents) | medium | medium | Heals as runs finish; the results page is not affected; follow-up: cap the streams in `FindingsTab` |
| Moving two component folders conflicts with parallel edits | medium | low | T-006 is the only task that touches them, before T-008 and T-009 |
| With parallel agents "latest review" on the PR list is the one that finishes last | certain | low | Existing meaning of that list; per-run results are on the new page |
| A run cancelled after its claim can still end as `done` | low | low | Known gap, documented; outside AC-036 |
| Migration or seed silently does nothing on Windows | medium | high | T-001 checks the columns in the database |
| One implementer runs out of turns on T-009 | medium | medium | Build in the order `RunHeader`, `ColumnsView`, `TabsView`, `DisagreementBlock`; each is usable alone. Split off `DisagreementBlock` if needed |

## Deviations

| Convention | Where | Why it is broken |
|---|---|---|
| MC-08 lists parent reference, queued state, wall-clock end, memory key | `agent_runs.agent_name` added | EC-05 needs the name after the agent row is gone; a reaped run has no trace to read it from |
| MC-03 lists the additions to `MultiAgentRun` | `pr_title`, `head_sha` added; `pr_number` required; `total_duration_ms` nullable | AC-046 shows the PR, finding links need the SHA, and a fully reaped run has no real end |
| MC-04 keeps the starter `ConflictTake` | `note` removed, `run_id` added, `agent_id` nullable | A note would be the invented reason the spec excludes; `run_id` identifies a take when the agent is deleted |
| MC-05 returns `null` when there is no run | `{ latest: … \| null }` | The client always parses a 200 body (`client/src/lib/api.ts:62`), and a handler returning bare `null` may send an empty one (Fastify behaviour NOT_CHECKED) |
| `reviews` still takes the whole `Container` | `reviews/service.ts`, `run-executor.ts` | Existing legacy wiring; refactoring it is outside this task and would widen the conflict with the parallel branch |
