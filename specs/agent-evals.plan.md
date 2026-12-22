<!-- planner-plan -->
# Plan — Agent evals (regression set for the product's reviewer agents)
Spec: specs/agent-evals.md (SPEC-04)

## Coverage

Tasks are T-001…T-024 (see Tasks). Test files are created by the test tasks T-016…T-021.
`unit` = `server/test/*.test.ts`, `it` = `server/test/*.it.test.ts`, `client` = colocated `*.test.tsx` / `*.test.ts`.

| AC / EC / NFR ID | Tasks | Test |
|---|---|---|
| AC-001 | T-013 | client `FindingCard.test.tsx` (button next to Accept/Dismiss when expanded) |
| AC-002 | T-013 | client `FindingCard.test.tsx` (undecided → disabled + hint text) |
| AC-003 | T-005, T-006, T-007 | it `evals-cases.it.test.ts` (accepted → active `must_find`) |
| AC-004 | T-005, T-006, T-007 | it `evals-cases.it.test.ts` (dismissed → draft `must_not_flag`) |
| AC-005 | T-004, T-006 | it `evals-cases.it.test.ts` (2-file PR → case diff holds only the finding's file; survives `pr_files` delete) |
| AC-006 | T-006 | it `evals-cases.it.test.ts` (change PR title later → case keeps the old one) |
| AC-007 | T-013 | client `FindingEvalCases.test.tsx` (draft response → editor opens) |
| AC-008 | T-001, T-003, T-013 | it `evals-cases.it.test.ts` (`eval_case_id` in reviews); client `FindingCard.test.tsx` |
| AC-009 | T-002, T-005 | it `evals-cases.it.test.ts` (two parallel POSTs → one row, same id) |
| AC-010 | T-004, T-006 | it `evals-cases.it.test.ts` (409 + reason, file missing and lines outside) |
| AC-011 | T-006 | it `evals-cases.it.test.ts` (null agent, deleted agent → 409) |
| AC-012 | T-006 | it `evals-cases.it.test.ts` (409) |
| AC-013 | T-005, T-006, T-010 | it `evals-cases.it.test.ts`; client `CaseEditor.test.tsx` (Confirm) |
| AC-014 | T-002 | it `evals-cases.it.test.ts` (delete review, then PR → case stays) |
| AC-020 | T-012 | client `EvalsTab.test.tsx` |
| AC-021 | T-010 | client `CaseEditor.test.tsx` (all fields by label) |
| AC-022 | T-008, T-010 | client `diff-files.test.ts`, `CaseEditor.test.tsx` |
| AC-023 | T-010 | client `CaseEditor.test.tsx` |
| AC-024 | T-010 | client `CaseEditor.test.tsx` (read-only JSON) |
| AC-025 | T-005, T-006 | it `evals-cases.it.test.ts` |
| AC-026 | T-005, T-006 | it `evals-cases.it.test.ts` (PUT on draft and on active) |
| AC-027 | T-004, T-008 | unit `evals-diff.test.ts`; client `diff-files.test.ts` |
| AC-028 | T-004, T-006 | unit `evals-diff.test.ts`; it `evals-cases.it.test.ts` (422, field `input_diff`) |
| AC-029 | T-004, T-006 | unit `evals-diff.test.ts` (three field cases) |
| AC-030 | T-010 | client `CaseEditor.test.tsx` (422 → open, input kept, field error) |
| AC-031 | T-010 | client `CaseEditor.test.tsx` (dirty close → confirm) |
| AC-032 | T-012 | client `EvalsTab.test.tsx` (cancel → no DELETE) |
| AC-033 | T-002, T-005 | it `evals-runs.it.test.ts` (delete case → run detail and metrics unchanged) |
| AC-034 | T-010 | client `CaseEditor.test.tsx` (close + reopen → off) |
| AC-035 | T-010 | client `CaseEditor.test.tsx` (one POST `/run` after save) |
| AC-036 | T-010 | client `CaseEditor.test.tsx` |
| AC-040 | T-009, T-012, T-014 | client `RunEvalsDialog.test.tsx` (4 cases × 3 = 12, preset 1) |
| AC-041 | T-005, T-006 | it `evals-runs.it.test.ts` |
| AC-042 | T-005, T-006 | it `evals-runs.it.test.ts` (enabled skills only, by name) |
| AC-043 | T-006 | unit `evals-executor.test.ts` (input object = snapshot; no case/agent reads) |
| AC-044 | T-006 | it `evals-runs.it.test.ts` (blocked fake LLM; edit case/skill/agent; prompt uses old text) |
| AC-045 | T-003, T-006 | unit `evals-executor.test.ts` (no intent / repo map / project context sections) |
| AC-046 | T-004, T-005 | unit `evals-fingerprint.test.ts`; it `evals-runs.it.test.ts` |
| AC-047 | T-005 | it `evals-runs.it.test.ts` (v1 → v2 → back to v1) |
| AC-048 | T-005 | it `evals-runs.it.test.ts` (409 "no active cases") |
| AC-049 | T-002, T-005 | it `evals-runs.it.test.ts` (two parallel POSTs → one accepted, one 409) |
| AC-050 | T-005, T-006, T-012 | it `evals-runs.it.test.ts`; client `EvalsTab.test.tsx` ("3 / 12") |
| AC-051 | T-005, T-006 | it `evals-runs.it.test.ts` (LLM call count stops growing) |
| AC-052 | T-005 | it `evals-runs.it.test.ts` (late finish does not overwrite `cancelled`) |
| AC-053 | T-005, T-007 | it `evals-runs.it.test.ts` (running row + new `buildApp` → `failed`) |
| AC-054 | T-006 | unit `evals-executor.test.ts` |
| AC-055 | T-006 | unit `evals-executor.test.ts` (1 of 3 trials throws → case errored + message) |
| AC-056 | T-004, T-006 | unit `evals-executor.test.ts` |
| AC-057 | T-006 | unit `evals-executor.test.ts` |
| AC-058 | T-006, T-007, T-012 | it `evals-runs.it.test.ts` (draft and active case, one LLM call) |
| AC-059 | T-005 | it `evals-runs.it.test.ts` (history, both dashboards and compare skip it) |
| AC-060 | T-002, T-006 | it `evals-runs.it.test.ts` (`agent_runs` and `reviews` counts unchanged) |
| AC-061 | T-002, T-003 | it `evals-runs.it.test.ts` (three tables empty for the agent) |
| AC-062 | T-003, T-006 | it `evals-runs.it.test.ts` (delete agent mid-run → no more LLM calls) |
| AC-070 | T-004 | unit `evals-scorer.test.ts` |
| AC-071 | T-004 | unit `evals-scorer.test.ts` |
| AC-072 | T-004 | unit `evals-scorer.test.ts` (range and whole diff) |
| AC-073 | T-004 | unit `evals-scorer.test.ts` |
| AC-074 | T-004 | unit `evals-scorer.test.ts` (pure module: imports neither an LLM port nor a service) |
| AC-075 | T-005, T-006 | it `evals-runs.it.test.ts` (dropped finding with range + reason) |
| AC-076 | T-004 | unit `evals-scorer.test.ts` |
| AC-077 | T-008, T-009 | client `EvalMetricCards.test.tsx` |
| AC-078 | T-009, T-012 | client `EvalsTab.test.tsx` |
| AC-079 | T-012 | client `EvalsTab.test.tsx` |
| AC-080 | T-004, T-005, T-012 | it `evals-cases.it.test.ts` (`stale`); client `EvalsTab.test.tsx` |
| AC-081 | T-010 | client `CaseEditor.test.tsx` (four outcome labels) |
| AC-090 | T-014 | client `RunHistory.test.tsx` (agent dashboard) |
| AC-091 | T-005, T-014 | it `evals-runs.it.test.ts`; client `RunHistory.test.tsx` |
| AC-092 | T-006, T-014 | unit `evals-executor.test.ts` (null cost); client `RunHistory.test.tsx` |
| AC-093 | T-005, T-014 | client `RunDetail.test.tsx` |
| AC-094 | T-005, T-014 | it `evals-dashboard.it.test.ts` (days=7); client `AgentEvalDashboard.test.tsx` |
| AC-095 | T-014 | client `AgentEvalDashboard.test.tsx` (request has `days=30`) |
| AC-100 | T-014 | client `RunHistory.test.tsx` (0/1/2/3 selected, failed run) |
| AC-101 | T-006, T-011 | unit `evals-comparison.test.ts` (args in either order); client `CompareModal.test.tsx` |
| AC-102 | T-004 | unit `evals-comparison.test.ts` |
| AC-103 | T-004, T-011 | unit `evals-comparison.test.ts`; client `CompareModal.test.tsx` |
| AC-104 | T-004, T-011 | same two files |
| AC-105 | T-011 | client `CompareModal.test.tsx` |
| AC-106 | T-011 | client `CompareModal.test.tsx` |
| AC-107 | T-011 | client `line-diff.test.ts`, `CompareModal.test.tsx` |
| AC-108 | T-004, T-011 | unit `evals-comparison.test.ts` (added, removed, reordered, changed version) |
| AC-109 | T-004, T-011 | client `CompareModal.test.tsx` |
| AC-110 | T-004, T-011 | unit `evals-comparison.test.ts` |
| AC-111 | T-011 | client `CompareModal.test.tsx` (no ok/crit colour on the cost delta) |
| AC-120 | T-004, T-014 | unit `evals-helpers.test.ts`; client `MetricTrendChart.test.tsx` |
| AC-121 | T-014 | client `MetricTrendChart.test.tsx` (0 and 1 ticks; value 0.2 inside the plot) |
| AC-122 | T-014 | client `MetricTrendChart.test.tsx` (hover and keyboard focus) |
| AC-123 | T-014 | client `MetricTrendChart/helpers.test.ts` |
| AC-124 | T-014 | client `MetricTrendChart.test.tsx` |
| AC-125 | T-014 | client `MetricTrendChart.test.tsx` |
| AC-126 | T-014 | client `MetricTrendChart/helpers.test.ts` |
| AC-127 | T-004, T-014 | unit `evals-helpers.test.ts` (exactly 1 pt drop → alert, 0.9 pt → none) |
| AC-128 | T-004, T-009 | unit `evals-helpers.test.ts`; client `EvalMetricCards.test.tsx` |
| AC-130 | T-008 | client `app-shell/helpers.test.ts` (NAV item, active key) |
| AC-131 | T-005, T-015 | it `evals-dashboard.it.test.ts` (recall series skips runs of another dataset version); client `EvalDashboardView.test.tsx` |
| AC-132 | T-015 | client `EvalDashboardView.test.tsx` |
| AC-133 | T-005, T-015 | it `evals-dashboard.it.test.ts` (21 runs → 20); client |
| AC-134 | T-015 | client `EvalDashboardView.test.tsx`; e2e `14-agent-evals.flow.json` |
| AC-135 | T-009, T-015 | client `EvalDashboardView.test.tsx` |
| AC-136 | T-008, T-015 | client `EvalDashboardView.test.tsx` (POST only for eligible agents) |
| AC-137 | T-008, T-015 | client `EvalDashboardView.test.tsx` (one 409 → name + reason) |
| AC-138 | T-012, T-014, T-015 | one error + Retry case in each page test |
| AC-139 | T-012 | client `EvalsTab.test.tsx` (link href) |
| AC-150 | T-024 | manual record |
| AC-151 | T-024 | manual record |
| AC-152 | T-024 | manual record |
| EC-01 | T-006, T-013 | = AC-002, AC-012 |
| EC-02 | T-005 | = AC-009 |
| EC-03 | T-006 | = AC-010 |
| EC-04 | T-006 | = AC-011 |
| EC-05 | T-013 | client `FindingCard.test.tsx` (dismissed finding with a case → "View eval case") |
| EC-06 | T-004 | unit `evals-diff.test.ts` (prose, deletion-only, binary, rename) |
| EC-07 | T-004 | = AC-027 |
| EC-08 | T-006 | = AC-044 |
| EC-09 | T-004, T-005 | = AC-042, AC-091, AC-108 |
| EC-10 | T-004 | unit `evals-scorer.test.ts` (recall 0, precision null, grounding null) |
| EC-11 | T-004 | unit `evals-scorer.test.ts` |
| EC-12 | T-004 | unit `evals-scorer.test.ts` |
| EC-13 | T-006 | = AC-055…AC-057 |
| EC-14 | T-007 | = AC-053 |
| EC-15 | T-004, T-014 | = AC-103, AC-104, AC-123, AC-124 |
| EC-16 | T-004 | = AC-102, AC-105 |
| EC-17 | T-006 | = AC-092 |
| EC-18 | T-005 | = AC-046 |
| EC-19 | T-003, T-006 | = AC-061, AC-062 |
| NFR-01 | T-004, T-005, T-006 | unit `evals-diff.test.ts` (200 KB boundary, bytes); it `evals-cases.it.test.ts` (101st active by create, confirm, finding) |
| NFR-02 | T-006 | it `evals-runs.it.test.ts` (response while the fake LLM is blocked) |
| NFR-03 | T-008 | client `evals.test.tsx` (refetch within 5 s under fake timers) |
| NFR-04 | T-016, T-017 | the listed suites; `assertNoRealAdapterInTest` (`container.ts:353`) |
| NFR-05 | T-001, T-016 | unit `evals-contract-mirror.test.ts` |
| NFR-06 | T-017 | `*.it.test.ts` + the existing Docker skip |
| NFR-07 | T-009, T-014 | client tests query by text / accessible name, never by colour |
| NFR-08 | T-008, T-010, T-011 | client `FocusModal.test.tsx` |
| NFR-09 | T-008 | client tests log no `MISSING_MESSAGE`; review grep |
| NFR-10 | T-010, T-011, T-014 | client `CaseEditor.test.tsx` (`<img onerror>` shown as text); no `Markdown` / `dangerouslySetInnerHTML` in eval UI |
| NFR-11 | T-006 | unit `evals-executor.test.ts` (logger spy: fields present, diff/prompt/output absent) |
| C-01…C-06, C-12 | T-001 | unit `contracts.test.ts`, `evals-contract-mirror.test.ts` |
| C-07…C-11 | T-007 | it suites |
| C-13 | T-002 | it suites (migrations apply) |
| C-14 | T-006 | existing, no change to reviewer-core |

## Context

`[R]` = read in this run. `[B]` = verified fact from the task brief, not re-read.

Server:
- `[R]` Engine call: `server/src/modules/reviews/run-executor.ts:226-252` — `const outcome = await reviewPullRequest({ systemPrompt: agent.systemPrompt, …`. Omitted parts vanish from the prompt (`:236-245`), so AC-045 is met by not passing `callers`, `repoMap`, `intent`, `specs`.
- `[R]` Outcome: `reviewer-core/src/review/run.ts:98-116` — `dropped: { finding: Finding; reason: string }[]`, `costUsd: number | null`. Cost is null as soon as one call has no price (`:188`). A throw loses the cost of the calls already made (`:178-192`).
- `[R]` `mode` depends on the diff: `run.ts:118-124`; map-reduce slices on `diff --git` lines (`reviewer-core/src/review/reduce.ts:58-72`), and that match is a substring (`line.includes(`b/${path}`)`), so `a.ts` also takes `a.tsx`. Do not use `sliceDiff` to cut the case diff.
- `[R]` Grounding: `reviewer-core/src/grounding.ts:41-46` sorts `start`/`end` before testing; `:66-70` keeps "full-file" kinds without a line check.
- `[R]` Skills: `server/src/modules/reviews/helpers.ts:111-123` `renderSkillsForPrompt` — `return s.trusted ? text : wrapUntrusted(…)`. It needs `trusted`.
- `[R]` Skill order is by name: `server/src/modules/agents/repository.ts:202-211` — "by skill name ascending (= prompt order)".
- `[R]` Task line: `reviews/helpers.ts:83-93` puts number, title and author of a PR in the trusted task text. Evals have no number or author.
- `[R]` PR body is cut to 4000 characters in the prompt: `reviewer-core/src/prompt.ts:38,131-133`.
- `[R]` Finding context: `server/src/modules/reviews/repository/review.repo.ts:103-117` `findingContext` → `{ finding, review, pull }`. `reviews.agent_id` has no FK (`server/src/db/schema/reviews.ts:18`), so a deleted agent leaves a dangling id and must be looked up.
- `[R]` `pr_files` → diff: `server/src/modules/reviews/diff-loader.ts:33-44`; files without `patch` are skipped (`:37`).
- `[R]` Parser: `server/src/adapters/git/diff-parser.ts:39-45` (a `+++ ` line renames the current file), `:70-74` (any other line, also the empty string after a trailing newline, counts as a new-side line).
- `[R]` Fire-and-forget pattern: `server/src/modules/reviews/service.ts:131-135`. Reaper: `server/src/app.ts:81-86`, awaited before routes are registered.
- `[R]` Errors: `server/src/platform/errors.ts:19-35` — `NotFoundError` 404, `ValidationError` 422 with `details`, `ConflictError` 409. Zod route failures answer 422 (`app.ts:132-141`).
- `[R]` Body limit: `server/src/app.ts:50` — 1 MiB. A 200 KB diff fits with JSON escaping.
- `[R]` Service wiring: `server/src/platform/container.ts:242-262` (`briefService`), route use `server/src/modules/brief/routes.ts:13-31`.
- `[R]` Agent delete: `server/src/modules/agents/repository.ts:87-93`, one `DELETE`, no transaction.
- `[R]` Template schema `server/src/db/schema/eval.ts:7-35`; barrel `server/src/db/schema.ts:37,76-77`; row types `server/src/db/rows.ts:12-22`.
- `[R]` Template contracts: `contracts/eval-ci.ts:1-89`; the only runtime consumer is `server/test/contracts.test.ts:209-229`. Finding DTO: `contracts/review-api.ts:15-20`.
- `[R]` Global rate limit is 120 requests per minute per IP (`server/src/platform/config.ts:46`).
- `[R]` `.github/workflows/server-unit.yml:19-27` runs on `server/**` and `reviewer-core/**` only.
- `[B]` drizzle-kit needs separate add and drop runs; latest migration is 0018.

Client:
- `[R]` `client/src/components/finding-card/FindingCard.tsx:77-112` (expanded body with the two buttons). Rendered from `FindingsPanel.tsx:115`, `CodeLine.tsx:96`, `UnanchoredFindings.tsx:25`.
- `[R]` PR page tabs and drawer: `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:134-208`. Reviews query key `["reviews", prId]` (`lib/hooks/reviews.ts:53`).
- `[R]` Agent editor: `AgentEditor.tsx:15-30`, `constants.ts:10-14`, `VALID_TABS` at `client/src/app/agents/[id]/page.tsx:15`.
- `[R]` `Modal` has `role="dialog"` but no Escape, no focus trap, no accessible name, and a hard-coded "Close" (`client/src/vendor/ui/kit/Modal.tsx:25-58`).
- `[R]` `LineChart` fills gaps with 0 and starts at 0.6 (`client/src/vendor/ui/charts/LineChart.tsx:22,35`). `MetricCard` shows an absolute delta with sign by icon and colour only (`MetricCard.tsx:53-66`).
- `[R]` `formatUsd(null)` → `NO_DATA = "—"` (`client/src/lib/format.ts:7,10`).
- `[R]` Every mutation error is already toasted (`client/src/lib/providers.tsx:41-42`). `ApiError.details` carries the server details (`client/src/lib/api.ts:8-17`).
- `[R]` `NAV` (`client/src/vendor/ui/nav.ts:29-36`); active key `eval` exists (`components/app-shell/helpers.ts:36`); `Icon.Gauge` exists (`vendor/ui/icons.tsx:58`).
- `[R]` Delete confirmations use `window.confirm` (`AgentCard.tsx:42`, `ConfigTab.tsx:62`).
- `[R]` `client/messages/en/eval.json` has `dashboard`, `caseEditor`, `evalsTab`, `page`; `client/src/test/intl.tsx:19` lists the namespaces.
- `[R]` Designs `specs/agent-evals/03-agent-dashboard.png` and `05-agent-evals-tab.png` viewed; the other four were not opened by the planner. Implementers open the one named in their task.

No Context7 lookup was made. One API is used here for the first time in the repo and is `inferred`: Drizzle `.for('no key update')` on a select inside a transaction. `pnpm typecheck` plus the concurrency it-test settle it; fallback `.for('update')`.

## Constraints

- `onion-architecture`: handlers do `schema` → `getContext` → one service call; SQL only in `repository.ts`; the service takes narrow `deps`; no import of another module's `service` / `repository` / `routes` / `helpers` (only `constants` / `types`).
- Migrations only through `pnpm db:generate`; never edit `.sql` or `meta/`. No dependency is added, so no lockfile changes.
- `server/src/vendor/shared` is the source of truth; `contracts/eval.ts` is byte-identical in both copies. `reviewer-core` compiles the server copy as source and uses none of the eval contracts; `mcp/` is not affected.
- Client code uses `import type` from `@devdigest/shared` only; runtime lists (statuses, limits) are mirrored locally.
- Server tests are outside `pnpm typecheck` (`server/INSIGHTS.md:16`): run them.
- Single API instance per DB (assumption of the existing reaper).
- No model call in any automated test.

## Assumptions

- **Case content** = diff, PR title, PR body, expectation. Name, notes, id and draft/active status are not content: a rename neither makes a new dataset version nor marks a result "edited". Title and body are compared with null and empty treated as equal.
- **Dataset fingerprint** is an order-independent multiset of case content hashes, so deleting a case and re-creating it with the same content returns to the old version (EC-18). Any earlier set run counts for AC-046/047, also failed and cancelled ones.
- **Single-case runs** are rows of `eval_runs` with `kind = 'single'`, run synchronously in the request, allowed for drafts, and not blocked by a set run in progress (AC-049 speaks about the set-run request).
- **A trial that throws** has no known cost. The run cost sums the trials that returned; it is null if one of those has a null cost or if none returned. See Open questions.
- **All trials of a case run** even after one of them failed, so progress stays exact.
- **Last result** of a case = its newest result row from a set or single run that is not cancelled.
- **Deltas** compare the shown run with the newest earlier `completed` run of the same dataset version. If the shown run is `partial`, no delta is shown, because it covers fewer cases.
- **Latest run, deltas and banner ignore the period filter**; AC-094 limits only history and trend.
- **200 KB** = 204,800 bytes in UTF-8. Diff limit → 422 on `input_diff`; from a finding → 409. Active-case limit → 409 on create, confirm and conversion.
- **The PR's current diff** (AC-005, AC-010) is the stored `pr_files` patch of the file.
- After a successful save the editor stays open on the saved case, so "Run case" and the run result are reachable.
- The agent switcher dropdown of design IN-04 is not built: no AC asks for it. "All agents" links back.
- Runs open in the page through `?run=<id>`, so a run is linkable and the recent-runs table of the workspace dashboard can point to it.

## Open questions

None blocks the work; the defaults above apply.
- [NEEDS CLARIFICATION: C-04 lists skills as `{ id, name, version, body }`, but AC-043 plus the "Untrusted inputs" rule need the skill's `trusted` flag from the snapshot. The plan adds `trusted`.]
- [NEEDS CLARIFICATION: "Untrusted inputs" wants the PR title delimited "like in a normal review", but a normal review puts the title undelimited into the trusted task line (`reviews/helpers.ts:83-93`). The plan wraps the title for evals only; the eval prompt therefore differs slightly from a real review.]
- [NEEDS CLARIFICATION: AC-092 does not cover errored trials, whose responses may have cost money that the engine does not report. The plan shows the known sum, so a `partial` run's cost can be too low.]
- [NEEDS CLARIFICATION: C-08 returns full C-02 in the case list: up to 100 × 200 KB = 20 MB per request. The plan returns a summary without `input_diff` and trial details in the list.]
- [NEEDS CLARIFICATION: AC-010 gives the reason "finding no longer matches the PR diff" also when GitHub sent no patch for a large file, although a normal review can see that file through the clone.]
- [NEEDS CLARIFICATION: AC-108 "reordered": prompt order is by skill name, so this happens only when a skill is renamed.]

## Design

### Shared

**Contract file** — new `contracts/eval.ts`, same bytes in both copies, importing only `zod`:

```ts
export const EvalOwnerKind = z.enum(['skill', 'agent']);           // moved from knowledge.ts
export const EvalRangeFields = { file: z.string().min(1), start_line: z.number().int().min(1), end_line: z.number().int().min(1) };
export const EvalExpectation = z.union([
  z.object({ type: z.literal('must_find'), ...EvalRangeFields }).strict(),
  z.object({ type: z.literal('must_not_flag'), ...EvalRangeFields }).strict(),
  z.object({ type: z.literal('must_not_flag'), whole_diff: z.literal(true) }).strict(),
]);
export const EvalInputMeta = z.object({ title: z.string().nullable(), body: z.string().nullable() });
export const EvalCaseStatus = z.enum(['draft', 'active']);
export const EvalCaseInput = z.object({ name: z.string().trim().min(1), input_diff: z.string(), input_meta: EvalInputMeta, expected_output: EvalExpectation, notes: z.string().nullable() });

export const EvalFindingOutcome = z.enum(['matched', 'false_positive', 'unlabelled', 'invalid_citation']);
export const EvalFinding = z.object({ file, start_line, end_line, severity, category, title, rationale, outcome: EvalFindingOutcome, drop_reason: z.string().nullable() });
export const EvalTrial = z.object({ index, passed: z.boolean().nullable(), findings: z.array(EvalFinding), error: z.string().nullable(), duration_ms, cost_usd: nullable });
export const EvalCaseResultStatus = z.enum(['passed', 'failed', 'errored']);
export const EvalCaseResultSummary = z.object({ run_id, case_id, kind: z.enum(['set', 'single']), status: EvalCaseResultStatus, finished_at, error: nullable, stale: z.boolean() });
export const EvalCaseResult = EvalCaseResultSummary.extend({ case_name, input_diff, input_meta, expected_output, trials: z.array(EvalTrial), duration_ms, cost_usd });

export const EvalCaseSummary = z.object({ id, owner_kind, owner_id, name, status, expected_output, source_finding_id: nullable, last_result: EvalCaseResultSummary.nullable(), created_at, updated_at });
export const EvalCase = EvalCaseSummary.extend({ input_diff, input_meta, notes: nullable, last_result: EvalCaseResult.nullable() });

export const EvalRunStatus = z.enum(['running', 'completed', 'partial', 'failed', 'cancelled']);
export const EvalRunInput = z.object({ trials: z.number().int().min(1).max(5) });
export const EvalRunRecord = z.object({ /* every field of C-03 */ });
export const EvalRunConfig = z.object({ provider, model, strategy, system_prompt, skills: z.array(z.object({ id, name, version, body, trusted: z.boolean() })) });
export const EvalRunDetail = EvalRunRecord.extend({ config: EvalRunConfig, results: z.array(EvalCaseResult) });

export const EvalMetrics = z.object({ recall: nullable, precision: nullable, citation_accuracy: nullable });
export const EvalConfigChange = z.discriminatedUnion('kind', [ provider|model|strategy: { from, to }, skill_added|skill_removed: { name, version }, skill_version: { name, from, to }, skills_reordered: {} ]);
export const EvalComparison = z.object({ base: EvalRunRecord, target: EvalRunRecord, common_cases: int, dataset_mismatch: boolean,
  base_metrics: EvalMetrics.nullable(), target_metrics: EvalMetrics.nullable(), deltas_pp: EvalMetrics.nullable(),
  cost_delta_usd: nullable, base_prompt, target_prompt, config_changes: z.array(EvalConfigChange),
  regressed: z.array({ case_id, name }), fixed: z.array({ case_id, name }) });

export const EvalAlert = z.object({ metric: z.enum(['recall', 'precision', 'citation_accuracy']), drop: z.number(), agent_version: int });
export const EvalTrendPoint = z.object({ run_id, ran_at, status, recall, precision, citation_accuracy, model, agent_version, dataset_version, cost_usd, trials });
export const EvalAgentDashboard = z.object({ agent: { id, name, provider, model, enabled }, active_cases: int, running: EvalRunRecord.nullable(),
  latest: EvalRunRecord.nullable(), deltas_pp: EvalMetrics.nullable(), alerts: z.array(EvalAlert), trend: z.array(EvalTrendPoint), runs: z.array(EvalRunRecord) });
export const EvalAgentRow = z.object({ agent_id, name, model, enabled, active_cases, running: boolean, latest: EvalRunRecord.nullable(), recall_series: z.array(z.number()) });
export const EvalDashboard = z.object({ agents: z.array(EvalAgentRow), recent_runs: z.array(EvalRunRecord) });
```

Each schema also exports its `z.infer` type. Elided fields are plain `z.string()` / `z.number()` / `z.number().int()`. `provider` and `strategy` are strings so that the file does not depend on files that already drift. `deltas_pp` are percentage points (4 = 4 pt).

Removed from both copies: `EvalPerTrace`, `EvalRun`, `EvalOwnerKind`, `EvalCase` (`knowledge.ts:122-157`) and `EvalCaseInput`, `EvalRunRecord`, `EvalRunResult`, `EvalTrendPoint`, `EvalDashboard` (`eval-ci.ts:15-89`). `FindingRecord` gains `eval_case_id: z.string().nullish()`; nullish keeps existing fixtures compiling, the server always sends a value or null. `reviewer-core` only recompiles.

**API** (ids are `IdParams`; unknown id or other workspace → 404):

| Route | Request | Response | Errors |
|---|---|---|---|
| `POST /findings/:id/eval-case` | — | 200 `EvalCase` (new or existing) | 409 undecided / agent not found / finding no longer matches the PR diff / a limit |
| `GET /agents/:id/eval-cases` | — | `EvalCaseSummary[]`, newest first | |
| `POST /agents/:id/eval-cases` | `EvalCaseInput` | 200 `EvalCase` | 422 field, 409 limit |
| `GET`, `PUT`, `DELETE /eval-cases/:id` | PUT `EvalCaseInput` | `EvalCase`; DELETE `{ ok: true }` | 422 field |
| `POST /eval-cases/:id/confirm` | — | `EvalCase`, idempotent | 409 limit |
| `POST /eval-cases/:id/run` | — | `EvalCaseResult`, after the model answered | a model error is a 200 result with status `errored` |
| `POST /agents/:id/eval-runs` | `EvalRunInput` | 200 `EvalRunRecord`, `running` | 409 no active cases / run in progress |
| `POST /eval-runs/:id/cancel` | — | `EvalRunRecord`; no-op when already finished | |
| `GET /agents/:id/eval-runs?days=` | 7, 30, 90; absent = all | `EvalRunRecord[]` | |
| `GET /eval-runs/compare?base=&target=` | two ids | `EvalComparison` | 409 other agent or a status other than completed/partial |
| `GET /eval-runs/:id` | — | `EvalRunDetail` | 404 for a single-case run |
| `GET /agents/:id/eval-dashboard?days=` | default 30 | `EvalAgentDashboard` | |
| `GET /eval-dashboard` | — | `EvalDashboard` | |

Field errors: `ValidationError(message, { field })`, `field` ∈ `input_diff`, `expected_output.file`, `expected_output.start_line`, `expected_output.end_line`. The client reads `ApiError.details.field`.

**Data model** (`server/src/db/schema/eval.ts`):

- `eval_cases`: add `status text not null default 'draft'`, `source_finding_id uuid` → `findings.id` `on delete set null` with a unique index (PostgreSQL allows many nulls), `created_at`, `updated_at` timestamptz not null default now(). `input_diff`, `input_meta`, `expected_output` become not null. Index `(owner_kind, owner_id)`. `input_files` stays, unused.
- `eval_runs`: add `workspace_id` FK cascade, `agent_id` FK `agents` cascade, `kind text` (`set` | `single`), `status`, `agent_version`, `provider`, `model`, `config jsonb`, `snapshot jsonb`, `skills_hash text`, `skills_changed boolean`, `dataset_fingerprint text`, `dataset_version int` (null for single), `trials`, `executions_done`, `executions_total`, `tp`, `fp`, `fn`, `invalid_citations`, `unlabelled`, `cases_passed`, `cases_scored`, `cases_errored`, `cases_total` (int not null default 0), `error text`. Keep `ran_at`, `recall`, `precision`, `citation_accuracy`, `duration_ms`, `cost_usd`. Drop `case_id`, `actual_output`, `pass`.
  Indexes: partial unique `eval_runs_one_active_uq (agent_id) where status = 'running' and kind = 'set'`; `(agent_id, ran_at desc)`; `(workspace_id, ran_at desc)`.
- `eval_run_results` (new): `id`, `run_id` FK `eval_runs` cascade, `case_id uuid not null` **without FK** (AC-033), `case_name`, `content_hash`, `status`, `tp`, `fp`, `fn`, `unlabelled`, `kept`, `dropped`, `trials jsonb`, `error`, `duration_ms`, `cost_usd`, `finished_at`. Unique `(run_id, case_id)`; index `(case_id, finished_at desc)`.

**Integration.** T-001 and T-002 land first in the main session. After that the server and client streams share no file and no build output; they meet only through `contracts/eval.ts` and the route table above.

### Backend

**Module layout** — `server/src/modules/evals/`:

| File | Ring | Holds |
|---|---|---|
| `constants.ts` | domain | `MAX_CASE_DIFF_BYTES`, `MAX_ACTIVE_CASES`, `EVAL_CONCURRENCY = 3`, `RECENT_RUNS_LIMIT = 20`, `RECALL_SERIES_LENGTH = 10`, `ALERT_DROP_PP = 1` |
| `types.ts` | domain | snapshot/config types, `EvalReviewReads` (local narrow interface over `reviewRepo`) |
| `diff.ts` | domain | `normalizeCaseDiff`, `parseCaseDiff`, `fileDiffFromPatch`, `validateCase` |
| `fingerprint.ts` | domain | `caseContentHash`, `datasetFingerprint`, `skillsHash` |
| `scorer.ts` | domain | `scoreTrial`, `scoreCase`, `poolMetrics`, `runStatus` |
| `comparison.ts` | domain | `compareRuns`, `diffConfig` |
| `helpers.ts` | domain | row → DTO, `deltas`, `alerts`, `trend` |
| `repository.ts` | infrastructure | all SQL |
| `run-executor.ts` | application | executes a stored run |
| `service.ts` | application | use cases |
| `routes.ts` | driving | 15 handlers |

**Decisions with grounding**

1. *Diff normalisation lives in evals, not in the shared parser.* `parseUnifiedDiff` is used by real reviews; changing it would change their behaviour. `normalizeCaseDiff` walks the text, counts the lines left in the current hunk from its `@@` header, and only outside a hunk treats `--- x` + `+++ y` as a file start, inserting `diff --git a/y b/y` when the block has none. Counting avoids reading a deleted SQL comment (`--- foo`) as a header. It also strips one trailing newline, because the parser counts the empty last line as a new-side line (`diff-parser.ts:70-74`). The user's text is stored as typed; normalisation runs at validation and at execution, so `diff --git` is there for map-reduce slicing.
2. *Validation uses the grounding line set.* `validateCase` needs at least one file with a new-side line (EC-06) and tests range intersection with the parsed `newLineNumbers`, the same set that grounding uses, so a saved `must_find` case can always be met.
3. *The finding's file diff* is built from that one `pr_files` row (`diff --git` + `---` + `+++` + patch), not with `sliceDiff` (substring match, see Context).
4. *Scorer is a pure function* of `(expectation, kept, dropped)`. It sorts start/end like grounding does. `must_find`: any match → TP 1, all matching findings get `matched`, the rest `unlabelled`. `must_not_flag`: every match is an FP, the rest `unlabelled`. Dropped findings get `invalid_citation` and the reason. Case counts are sums over trials; run metrics are computed from pooled counts, never from averaged ratios. An errored case contributes nothing.
5. *Dataset version.* `caseContentHash` = sha256 of a canonical JSON array `[diff, title ?? '', body ?? '', expectation fields in fixed order]`; `datasetFingerprint` = sha256 of the sorted hashes. In the start transaction: same agent + same fingerprint → that version, otherwise `max(dataset_version) + 1`.
6. *Start is one transaction that locks the agent row* (`select … for no key update`, workspace-scoped). It then checks for a running set run (409), reads active cases (0 → 409) and enabled linked skills ordered by name, computes version and `skills_changed` (same agent version as the previous set run and a different `skills_hash`), and inserts the run with snapshot and config. The lock serialises two starts for one agent, so versions cannot be assigned twice, and it keeps the agent row and the snapshot consistent. Create, confirm and finding conversion take the same lock before counting active cases, so the limit of 100 cannot be passed by parallel requests. The agent delete takes the row lock too.
7. *One active run* is guaranteed by the lock and, as a backstop, by the partial unique index; a unique violation (`23505`) on it is mapped to the same 409.
8. *Snapshot storage.* Snapshot and config are jsonb on `eval_runs`, as C-13 says. A run can hold 20 MB, so every list, dashboard and progress query selects explicit columns and never `snapshot`, `config` or `trials`. Progress updates touch only scalar columns; PostgreSQL keeps the unchanged TOAST values.
9. *Cancel and agent delete go through the database, not through `RunBus`.* Before each execution the executor asks `isRunning(runId)`; cancelled (status changed) and deleted (row gone by cascade) both answer false. Progress and the final update carry `where status = 'running'`, so a late finish cannot overwrite `cancelled`. No SSE is needed: the client polls.
10. *Executor.* Fire-and-forget like `reviews/service.ts:133`, `p-queue` (already a server dependency) with concurrency 3 over case × trial. It reads only the stored run. Prompt: captured system prompt, `renderSkillsForPrompt(config.skills)`, `prDescription` = body, `task` = shared rules + the title in `wrapUntrusted('pr-title', …)`, `diff` = parsed normalised case diff, `sessionId` = `eval:<runId>:<caseId>`. `llm()` is resolved inside the trial, so a missing key becomes a case error and the run ends `failed` with the message.
11. *Result rows are written once per case*, when its last trial settles. A foreign key error there means that the agent was deleted: log and stop.
12. *Agent deletion.* `eval_runs.agent_id` cascades to results. `eval_cases.owner_id` is polymorphic and has no FK, so `AgentsRepository.deleteById` becomes a transaction: lock agent, delete its `eval_cases`, delete agent.
13. *Isolation from review statistics* (AC-060) follows from writing neither `agent_runs` nor `reviews`.
14. *Comparison.* Common cases are result rows with the same `content_hash` that are scored in both runs. Duplicates of one hash are paired by `case_id` first, then in order, as a multiset. Metrics are pooled over the stored counts of those rows only.

```mermaid
sequenceDiagram
  participant W as Web
  participant S as EvalsService
  participant R as EvalsRepository
  participant X as EvalRunExecutor
  participant L as LLM port
  W->>S: POST /agents/:id/eval-runs {trials}
  S->>R: startSetRun (tx, agent row locked)
  R-->>S: run (running, snapshot, config, version)
  S--)X: execute(runId), not awaited
  S-->>W: EvalRunRecord (running)
  loop case x trial, 3 at a time
    X->>R: isRunning(runId)?
    X->>L: reviewPullRequest(snapshot only)
    X->>X: scoreTrial (pure)
    X->>R: progress + 1, result row per finished case
  end
  X->>R: finish where status = running
  W->>S: GET eval-dashboard (every 4 s)
```

**Affected files**
- create: the 11 files above; `server/src/platform/skill-prompt.ts` (cross-module pure helper).
- modify: `server/src/modules/reviews/{helpers,constants,service,findings,repository}.ts`, `reviews/repository/review.repo.ts`, `server/src/modules/agents/repository.ts`, `server/src/platform/container.ts`, `server/src/modules/index.ts`, `server/src/app.ts`, `server/src/db/{schema,rows}.ts`, `server/src/db/schema/eval.ts`.

### Frontend

**Routes**: `/eval` (workspace dashboard), `/eval/agents/[id]?days=&run=` (agent dashboard), `/agents/[id]?tab=evals`.

**Affected files**
- create `src/lib/hooks/evals.ts`; `src/lib/{diff-files,line-diff,eval-format}.ts`; `src/components/{focus-modal,run-evals-dialog,eval-metric-cards,eval-run-status,eval-case-editor}/`; `src/app/eval/**`; `AgentEditor/_components/EvalsTab/`; PR page `_components/FindingEvalCases/`; `finding-card/EvalCaseContext.tsx` and `finding-card/_components/EvalCaseAction/`.
- modify `src/vendor/ui/nav.ts`, `src/vendor/ui/kit/Modal.tsx`, `messages/en/{eval,agents}.json`, `src/test/intl.tsx`, `src/lib/hooks/index.ts`, `AgentEditor.tsx` + `constants.ts`, `agents/[id]/page.tsx`, PR `page.tsx`, `FindingCard.tsx`.

**Decisions with grounding**
- *Hooks and keys*: `["eval-cases", agentId]`, `["eval-case", id]`, `["eval-agent-dashboard", agentId, days]`, `["eval-dashboard"]`, `["eval-run", id]`, `["eval-compare", base, target]`. Both dashboards poll every 4000 ms while mounted and visible, also when idle, because a run can start in another tab (NFR-03). That is 15 requests per minute per open page, under the limit of 120. The case list refetches when `running` changes or progresses.
- *`FocusModal`* wraps the vendor `Modal`: focuses the first control, cycles Tab, calls `onClose` on Escape, restores focus on unmount. `Modal` gets two optional props, `ariaLabel` and `closeLabel`, so that the dialog has a name and no English default leaks.
- *Finding action*: `FindingCard` is rendered in three places, two of them deep in the diff viewer, and its tests have no `QueryClient`. So the PR page provides a context (`convert`, `view`, `pendingId`) and `EvalCaseAction` reads it. Without a provider it renders nothing, and existing tests keep working. `EvalCaseAction` calls `useTranslations("eval")` only inside this conditional child (`client/INSIGHTS.md:34`).
- *The editor is a shared component* because two routes use it (agent editor, PR page).
- *The trend chart is a hand-written SVG* in the route, not `LineChart`: gaps, broken lines, a second marker shape, focusable points and tooltips are all missing there, and recharts' responsive container has no size in jsdom. Segment building is a pure helper.
- *Prompt line diff*: pure LCS helper `line-diff.ts` with common prefix/suffix trimming; no dependency.
- *Run all agents* is one mutation whose function uses `Promise.allSettled` over the POSTs and resolves with a per-agent result list, so the global error toast does not fire once per agent and AC-137 can name each one.
- *States*: each page has skeleton, `ErrorState` with `retryLabel`, and empty state. Diff, PR text and model text render as text in `<pre>` / `<span>`; not with `Markdown`.

## Tasks

Order and waves (one working tree, disjoint file scopes):

| Wave | Server stream | Client stream | Other |
|---|---|---|---|
| 0 (main session) | T-001, T-002 | | |
| 1 | T-003 ∥ T-004 | T-008 | |
| 2 | T-005 → T-006 → T-007 | T-009 ∥ T-010 ∥ T-011 | T-016 as soon as T-006 is done |
| 3 | | T-012 ∥ T-013 ∥ T-014 ∥ T-015 | T-017, T-018 |
| 4 | | | T-019 ∥ T-020 ∥ T-021 ∥ T-022 ∥ T-023 |
| 5 (user) | | | T-024 |

Single owners of shared files: both `vendor/shared` copies, `eval-ci.ts`, `knowledge.ts`, `review-api.ts` → T-001; schema barrel and `rows.ts` → T-002; finding DTO code → T-003; Container, `modules/index.ts`, `app.ts` → T-007; nav, all `messages/en/*.json`, `test/intl.tsx`, hooks barrel, `Modal.tsx` → T-008. A later task that needs another string asks the owner or adds it alone after the wave; parallel client tasks must not edit `eval.json`.

Server commands run in `server/`, client commands in `client/`.

1. **T-001** [shared] Eval contracts in their own file, old ones removed, finding DTO field
   - Files: create `server/src/vendor/shared/contracts/eval.ts`, `client/src/vendor/shared/contracts/eval.ts`; modify in both copies `contracts/{knowledge,eval-ci,review-api}.ts` and `index.ts`; modify `server/test/contracts.test.ts` (replace the `EvalRun` block), `.github/workflows/server-unit.yml` (add `client/src/vendor/shared/contracts/eval.ts` to both `paths:` lists)
   - Depends on: —
   - Covers: C-01…C-06, C-12, AC-008, NFR-05
   - Skills: `zod`, `onion-architecture`
   - Check: `pnpm typecheck` in `server/` and `client/` and `npm run typecheck` in `reviewer-core/` exit 0; `cmp` of the two `eval.ts` files exits 0; `pnpm exec vitest run contracts.test` passes.
2. **T-002** [shared] Schema and two generated migrations
   - Files: modify `server/src/db/schema/eval.ts`, `server/src/db/schema.ts`, `server/src/db/rows.ts` (`EvalCaseRow`, `EvalRunRow`, `EvalRunResultRow`); generated `server/src/db/migrations/0019_*.sql`, `0020_*.sql` and `meta/`
   - Steps: (a) add columns, indexes and the new table, keep `case_id`, `actual_output`, `pass`; `pnpm db:generate`; (b) remove the three columns; `pnpm db:generate`. Never edit the SQL. New not-null columns without default are safe because no code ever wrote these tables; if `select count(*) from eval_runs` is not 0 locally, stop and ask.
   - Depends on: —
   - Covers: C-13, AC-009, AC-014, AC-033, AC-049, AC-060, AC-061
   - Skills: `drizzle-orm-patterns`, `postgresql-table-design`
   - Check: `pnpm db:migrate` exits 0 on the dev DB; a third `pnpm db:generate` reports no changes; `0020` contains only drops; `pnpm typecheck` exits 0.
3. **T-003** [backend] [P] Prepare reviews and agents
   - Files: create `server/src/platform/skill-prompt.ts`; modify `server/src/modules/reviews/helpers.ts`, `constants.ts`, `service.ts`, `findings.ts`, `repository.ts`, `repository/review.repo.ts`, `server/src/modules/agents/repository.ts`
   - Do: move `renderSkillsForPrompt` + `PromptSkill` to `platform/skill-prompt.ts` and re-export from `reviews/helpers.ts`; move the rules sentence of `taskLine` to `reviews/constants.ts` as `REVIEW_TASK_RULES` (output of `taskLine` unchanged); add `evalCaseIdsByFinding(findingIds)` to the review repository and `eval_case_id` to `findingRowToDto` for both the reviews list and the accept/dismiss response; make `deleteById` transactional (Decision 12).
   - Depends on: T-001, T-002
   - Covers: AC-008, AC-045, AC-061, AC-062, EC-19
   - Skills: `onion-architecture`, `drizzle-orm-patterns`
   - Check: `pnpm typecheck` exits 0; `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes with no change to existing prompt tests; `pnpm exec vitest run agents-versions.it.test` passes.
4. **T-004** [backend] [P] Pure domain of evals
   - Files: create `server/src/modules/evals/{constants,types,diff,fingerprint,scorer,comparison,helpers}.ts`
   - Depends on: T-001, T-002
   - Covers: AC-005, AC-010, AC-027…AC-029, AC-046, AC-056, AC-070…AC-074, AC-076, AC-080, AC-102…AC-104, AC-108…AC-110, AC-120, AC-127, AC-128, EC-06, EC-07, EC-09…EC-12, EC-15, EC-16, NFR-01
   - Notes: compare drops with a tolerance (`drop >= 1 - 1e-9` in points): 0.91 − 0.90 is not exact in floating point.
   - Skills: `onion-architecture`, `zod`
   - Check: `pnpm typecheck` exits 0; `grep -nE "drizzle|db/(schema|client)|container|LLMProvider" src/modules/evals/{diff,fingerprint,scorer,comparison,helpers}.ts` prints nothing.
5. **T-005** [backend] Repository
   - Files: create `server/src/modules/evals/repository.ts`
   - Do: case CRUD with the agent lock and the limit count; `insertFromFinding` with `on conflict (source_finding_id) do nothing` then select; `startSetRun` and `startSingleRun` transactions; `isRunning`, `addProgress`, `insertResult`, `finishRun`, `cancelRun`, `reapStaleRuns` (set and single); list/detail/compare/dashboard reads with explicit columns; last result per case via `distinct on (case_id)`; recall series and latest run per agent via a window function; the recall series holds only runs with the latest run's dataset version, so the sparkline never joins different case sets (G-06).
   - Depends on: T-003, T-004
   - Covers: AC-003, AC-004, AC-009, AC-013, AC-025, AC-026, AC-033, AC-041, AC-042, AC-046…AC-053, AC-059, AC-075, AC-080, AC-091, AC-093, AC-094, AC-131, AC-133, EC-02, EC-18, NFR-01
   - Skills: `drizzle-orm-patterns`, `postgresql-table-design`, `onion-architecture`
   - Check: `pnpm typecheck` exits 0; no `select()` without a column list on `evalRuns` / `evalRunResults` outside the run-detail, executor-load and comparison reads.
6. **T-006** [backend] Executor and service
   - Files: create `server/src/modules/evals/run-executor.ts`, `server/src/modules/evals/service.ts`
   - Do: finding conversion looks for an existing case first and returns it (AC-009, EC-05), and only then checks decision, agent, diff match and limits. `EvalsService` takes `{ repo, reviews, llm }`; the logger is passed per call. Log one line at start and one at the end with run id, agent id, status, counts, duration, cost; never diffs, prompts or model output, and log only the class of a trial error because messages may quote model output.
   - Depends on: T-005
   - Covers: AC-003…AC-006, AC-010…AC-013, AC-025, AC-026, AC-028, AC-029, AC-041…AC-045, AC-050…AC-052, AC-054…AC-058, AC-060, AC-062, AC-075, AC-092, AC-101, EC-01…EC-04, EC-08, EC-13, EC-17, EC-19, NFR-01, NFR-02, NFR-11, C-14
   - Skills: `onion-architecture`
   - Check: `pnpm typecheck` exits 0; `grep -n "agentRuns\|insertReview\|projectContext\|repoIntel\|intent" src/modules/evals/*.ts` prints nothing.
7. **T-007** [backend] Routes and wiring
   - Files: create `server/src/modules/evals/routes.ts`; modify `server/src/platform/container.ts` (lazy `evalsService` getter), `server/src/modules/index.ts`, `server/src/app.ts` (second reaper call in its own `try/catch` next to the existing one)
   - Depends on: T-006
   - Covers: C-07…C-11, AC-003, AC-004, AC-053, AC-058, EC-14
   - Skills: `fastify-best-practices`, `onion-architecture`, `zod`
   - Check: `pnpm typecheck` and the unit suite pass; the four greps of the `onion-architecture` checklist show no new hit; depcruise from the repo root (command in `INSIGHTS.md:25`) reports no new violation; `curl -s localhost:13001/eval-dashboard` answers 200 on the dev stack.
8. **T-008** [frontend] Client foundation
   - Files: create `client/src/lib/hooks/evals.ts`, `client/src/lib/diff-files.ts`, `client/src/lib/eval-format.ts`, `client/src/components/focus-modal/{FocusModal.tsx,index.ts}`, `client/src/test/evals.ts` (fixtures); modify `client/src/lib/hooks/index.ts`, `client/src/vendor/ui/nav.ts` (item `eval`, "Eval Dashboard", icon `Gauge`, href `/eval`), `client/src/vendor/ui/kit/Modal.tsx`, `client/messages/en/eval.json` (all strings of T-009…T-015, unused template keys removed), `client/messages/en/agents.json` (`editor.tabs.evals`), `client/src/test/intl.tsx`
   - Depends on: T-001
   - Covers: AC-022, AC-027, AC-077, AC-130, AC-136, AC-137, NFR-03, NFR-08, NFR-09
   - Skills: `client-layout`, `react-best-practices`, `next-best-practices`
   - Check: `pnpm typecheck` and `pnpm test` pass.
9. **T-009** [frontend] [P] Shared run dialog, metric cards, status badge
   - Files: create `client/src/components/run-evals-dialog/`, `client/src/components/eval-metric-cards/`, `client/src/components/eval-run-status/` (each `<Name>.tsx`, `index.ts`, `styles.ts`)
   - Do: the dialog takes a list of `{ agentId, name, activeCases }`, so it serves one agent and "Run all agents"; the delta is text with a sign ("+4 pt", "−2 pt").
   - Depends on: T-008
   - Covers: AC-040, AC-077, AC-078, AC-128, AC-135, NFR-07, NFR-08
   - Skills: `client-layout`, `react-best-practices`
   - Check: `pnpm typecheck` exits 0.
10. **T-010** [frontend] [P] Case Editor
    - Files: create `client/src/components/eval-case-editor/` (`CaseEditor.tsx`, `index.ts`, `styles.ts`, `helpers.ts`, `_components/{ExpectationFields,LastResult}/`)
    - Design: `specs/agent-evals/06-case-editor.png` without the "Files" tab (UX-06)
    - Depends on: T-008
    - Covers: AC-013, AC-021…AC-024, AC-030, AC-031, AC-034…AC-036, AC-081, NFR-08, NFR-10
    - Skills: `client-layout`, `react-best-practices`
    - Check: `pnpm typecheck` exits 0; `grep -rn "Markdown\|dangerouslySetInnerHTML" src/components/eval-case-editor` prints nothing.
11. **T-011** [frontend] [P] Compare modal
    - Files: create `client/src/lib/line-diff.ts`, `client/src/app/eval/agents/[id]/_components/CompareModal/` (`CompareModal.tsx`, `index.ts`, `styles.ts`, `_components/{PromptDiff,ConfigChanges,CaseChanges}/`)
    - Design: `specs/agent-evals/04-compare-runs.png` without "Promote" (UX-05)
    - Depends on: T-008
    - Covers: AC-101, AC-103…AC-111, NFR-07, NFR-08, NFR-10
    - Skills: `client-layout`, `react-best-practices`
    - Check: `pnpm typecheck` exits 0.
12. **T-012** [frontend] [P] Evals tab in the agent editor
    - Files: create `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/` (with `_components/CaseRow/`); modify `AgentEditor/AgentEditor.tsx`, `AgentEditor/constants.ts`, `client/src/app/agents/[id]/page.tsx` (`VALID_TABS`)
    - Design: `specs/agent-evals/05-agent-evals-tab.png` without the Stats and CI tabs
    - Depends on: T-009, T-010
    - Covers: AC-020, AC-032, AC-040, AC-050, AC-058, AC-078…AC-080, AC-138, AC-139
    - Skills: `client-layout`, `react-best-practices`
    - Check: `pnpm typecheck` and `pnpm exec vitest run AgentEditor` pass.
13. **T-013** [frontend] [P] Finding card button and PR page
    - Files: create `client/src/components/finding-card/EvalCaseContext.tsx`, `client/src/components/finding-card/_components/EvalCaseAction/`, `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingEvalCases/`; modify `client/src/components/finding-card/FindingCard.tsx`, `client/src/components/finding-card/index.ts`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`
    - Design: `specs/agent-evals/01-finding-card.png` without "Learn" and "Reply"
    - Do: conversion, case deletion and case save invalidate `["reviews", prId]`.
    - Depends on: T-010
    - Covers: AC-001, AC-002, AC-007, AC-008, EC-01, EC-05
    - Skills: `client-layout`, `react-best-practices`
    - Check: `pnpm typecheck` passes and the existing `FindingCard`, `DiffTab`, `FindingsPanel` and `page.test` tests pass unchanged.
14. **T-014** [frontend] [P] Agent dashboard page
    - Files: create `client/src/app/eval/agents/[id]/page.tsx` and `_components/{AgentEvalDashboard,MetricTrendChart,RunHistory,RunDetail,DropBanner}/`
    - Design: `specs/agent-evals/03-agent-dashboard.png`
    - Depends on: T-009, T-011
    - Covers: AC-040, AC-090…AC-095, AC-100, AC-120…AC-127, AC-138, EC-15, NFR-07, NFR-10
    - Skills: `client-layout`, `next-best-practices`, `react-best-practices`
    - Check: `pnpm typecheck` exits 0; the page opens in `pnpm dev` without a module error.
15. **T-015** [frontend] [P] Workspace dashboard page
    - Files: create `client/src/app/eval/page.tsx` and `client/src/app/eval/_components/{EvalDashboardView,AgentEvalTable,RecentRuns}/`
    - Design: `specs/agent-evals/02-eval-dashboard.png`
    - Depends on: T-009
    - Covers: AC-131…AC-138
    - Skills: `client-layout`, `next-best-practices`, `react-best-practices`
    - Check: `pnpm typecheck` exits 0; the page opens in `pnpm dev` without a module error.
16. **T-016** [backend] Server unit tests (test-writer)
    - Files: create `server/test/evals-{diff,fingerprint,scorer,comparison,helpers,executor,contract-mirror}.test.ts`
    - Depends on: T-006
    - Covers: the unit rows of Coverage, NFR-04, NFR-05, NFR-11
    - Check: `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes; changing one byte of the client `eval.ts` makes `evals-contract-mirror.test.ts` fail (revert after).
17. **T-017** [backend] Server integration tests (test-writer)
    - Files: create `server/test/evals-cases.it.test.ts`, `server/test/evals-runs.it.test.ts`, `server/test/evals-dashboard.it.test.ts`
    - Notes: `MockLLMProvider` answers at once. For AC-044, AC-051, AC-062 and NFR-02 the test needs a local `LLMProvider` fake that waits for a promise the test resolves. Inject it through `overrides.llm`.
    - Depends on: T-007
    - Covers: the it rows of Coverage, NFR-02, NFR-06
    - Check: `pnpm exec vitest run evals-` passes with Docker and reports the it-files as skipped without it.
18. **T-018** [frontend] Client tests A (test-writer)
    - Files: create tests next to T-008…T-010 sources: `lib/hooks/evals.test.tsx`, `lib/diff-files.test.ts`, `focus-modal/FocusModal.test.tsx`, `run-evals-dialog/RunEvalsDialog.test.tsx`, `eval-metric-cards/EvalMetricCards.test.tsx`, `eval-case-editor/CaseEditor.test.tsx`; modify `app-shell/helpers.test.ts`
    - Depends on: T-009, T-010
    - Covers: their Coverage rows
    - Check: `pnpm test` and `pnpm typecheck` pass.
19. **T-019** [frontend] [P] Client tests B (test-writer)
    - Files: create `EvalsTab.test.tsx`, `FindingEvalCases.test.tsx`; modify `client/src/components/finding-card/FindingCard.test.tsx`
    - Depends on: T-012, T-013
    - Covers: their Coverage rows
    - Check: `pnpm test` and `pnpm typecheck` pass.
20. **T-020** [frontend] [P] Client tests C (test-writer)
    - Files: create `lib/line-diff.test.ts`, `CompareModal.test.tsx`, `MetricTrendChart.test.tsx`, `MetricTrendChart/helpers.test.ts`, `RunHistory.test.tsx`, `RunDetail.test.tsx`, `AgentEvalDashboard.test.tsx`, `EvalDashboardView.test.tsx` (colocated)
    - Depends on: T-011, T-014, T-015
    - Covers: their Coverage rows
    - Check: `pnpm test` and `pnpm typecheck` pass.
21. **T-021** [frontend] [P] Browser flow (test-writer)
    - Files: create `e2e/flows/14-agent-evals.flow.json`; modify `e2e/specs/coverage.md`
    - Do: sidebar → `/eval` → "No runs yet" → agent row → agent dashboard → agent's Evals tab → create a case by hand → row appears. No run is started, so no model key and no seed change are needed. This flow also catches a runtime import of `@devdigest/shared`, which typecheck and vitest do not.
    - Depends on: T-007, T-012, T-015
    - Covers: AC-020, AC-025, AC-130, AC-132, AC-134
    - Check: `./scripts/e2e.sh` passes (use `E2E_PG_PORT` if 5433 is taken; restart the dev client afterwards).
22. **T-022** [backend] [P] Server docs (doc-writer)
    - Files: create `server/specs/agent-evals.md` (as-built: tables, start transaction, scoring, statuses, cancel, reaper, limits); modify `server/README.md` (API map), `server/docs/architecture.md` (second reaper, `evalsService`), `server/CLAUDE.md` (pointer; eval tables are no longer "future")
    - Depends on: T-007
    - Check: every `path` named in the new document exists.
23. **T-023** [frontend] [P] Client docs (doc-writer)
    - Files: modify `client/specs/pages.md` (two routes, Evals tab, `?days=`, `?run=`), `client/docs/ui-architecture.md` (eval query keys, polling), `TESTING.md` (eval suites in "What each suite covers")
    - Depends on: T-012…T-015
    - Check: both routes and the six query keys appear in the documents.
24. **T-024** [backend] Manual sensitivity test — last task; **started by the user only, uses a real model and costs money**
    - Files: create `specs/agent-evals/sensitivity-test.md`
    - Do: (1) choose one agent and build at least 8 active cases, at least 5 of them `must_find`; (2) write in the record the expected change of each metric for the changed and the bad prompt **before** running; (3) tell the user the number of executions (3 runs × cases × 3 trials) and wait for a go; (4) run baseline, changed prompt, deliberately bad prompt with 3 trials each, without changing cases, model or skills; (5) record run ids, dataset version, model, skills, metrics, cost and the expected/measured table; (6) restore the baseline prompt.
    - Depends on: all other tasks
    - Covers: AC-150, AC-151, AC-152
    - Check: the three runs have one dataset version, model and skill set and `trials = 3`; recall(bad) < recall(baseline). If not, the task is not done: report it, do not pick other runs.

Before the hand-over of the whole feature: `pr-self-review`, `engineering-insights` wrap-up, all suites green.

## Test plan

### Backend
- Unit, happy path: a `must_find` and a `must_not_flag` case score to known counts. Edges that matter: zero denominators, pooled trials, header-only multi-file diff, a deleted line that starts with `--`, same cases in another order give the same fingerprint, comparison on a subset.
- Integration, happy path: create case → start run with the fake LLM → wait for `completed` → dashboard shows it. Edges: two parallel starts, cancel, agent delete mid-run, case edit mid-run, restart, 101st case.

### Frontend
- Happy path: create a case, start a run through the dialog, see progress, then metrics. Edges: 422 keeps input, unsaved-change confirm, null metric, dataset break, partial marker, one failed start of "Run all agents".

### e2e
- One flow without a model (T-021).

### Not worth a test
- Pixel layout, chart colours, drizzle-generated SQL text, message wording; `reviewer-core` (unchanged, own suite). AC-150…AC-152 cannot be automated without a real model.

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| drizzle-kit prompts because the first run still sees a rename candidate | medium | blocked migration | two runs as in T-002; the new table is only added, nothing is dropped in run (a) |
| Lists load snapshots (20 MB per run) and the API gets slow | medium | high | explicit columns (Decision 8), check in T-005 |
| A large set with many trials takes hours at concurrency 3, or hits provider limits | medium | medium | execution count shown first, progress, Cancel; concurrency is one constant |
| A synchronous single-case run is cut by navigation | low | low | the result is stored anyway; the case list shows it on the next fetch |
| GitHub sends no patch for a large file, so conversion answers 409 | medium | low | documented; the case can be written by hand |
| The eval prompt differs from a real review (no intent, repo map, documents) | certain | medium | accepted non-goal IN-13; state it in `server/specs/agent-evals.md` |
| `eval.json` edited by parallel tasks | medium | low | T-008 writes all strings first |
| Planner opened only two of six designs | medium | low | T-010, T-011, T-013, T-015 name the design file to open |
| Bad prompt does not lower recall (model finds the bugs anyway) | low | medium | choose a prompt that tells the agent to report nothing but style; expectation is written first |

## Deviations

| Convention | Where | Why it is broken |
|---|---|---|
| Spec C-04: skill fields | `EvalRunConfig.skills[].trusted` | needed to render skills from the snapshot with the trusted/untrusted wrapping |
| Spec C-08: list returns C-02 | `GET /agents/:id/eval-cases` returns `EvalCaseSummary` | avoids a 20 MB response; `GET /eval-cases/:id` returns full C-02 |
| Spec C-06: one `EvalDashboard` | split into `EvalDashboard` and `EvalAgentDashboard` | two shapes with no common field; a union would push checks to the client |
| A repository owns its tables | `agents/repository.ts` deletes `eval_cases`; `evals/repository.ts` reads `agents`, `agent_skills`, `skills`; `review.repo.ts` reads `eval_cases` ids | the deletes and the snapshot must be in one transaction with the agent lock; no cross-module import is added |
| Vendored UI stays as ported | `vendor/ui/kit/Modal.tsx` | two optional props, needed for an accessible name and i18n; existing callers are unaffected |
