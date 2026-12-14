# Spec — agent evals

As built: eval cases, runs over frozen inputs, scoring, statuses, cancel, the boot reaper and limits. Product intent and acceptance criteria: [../../specs/agent-evals.md](../../specs/agent-evals.md). Refs are `server/src/…`; module `modules/evals`, routes in `modules/evals/routes.ts`, contracts in `vendor/shared/contracts/eval.ts`.

## Tables (`db/schema/eval.ts`)

| Table | Holds |
|-------|-------|
| `eval_cases` | one frozen diff + exactly one expectation (`must_find` / `must_not_flag` on a line range, or `whole_diff`); `status` `draft` / `active`; `owner_kind` / `owner_id` (no FK); `source_finding_id` (FK, `set null`, unique); `content_hash` |
| `eval_runs` | one run: `kind` `set` / `single`, `status`, the agent's `config` and the cases' `snapshot` (jsonb), `dataset_fingerprint`, `dataset_version`, `trials`, execution progress, counters, metrics, `cost_usd`, `error` |
| `eval_run_results` | one row per case and run (unique `(run_id, case_id)`), written once when the case's last trial settles; `case_id` has no FK, so results outlive the case |

- **EV-1** `owner_id` has no FK. `AgentsRepository.deleteById` (`modules/agents/repository.ts`) locks the agent row, deletes its cases and the agent in one transaction. `eval_runs.agent_id` cascades, and results cascade with their run.
- **EV-2** `eval_cases.content_hash` (migration `0021_goofy_sauron.sql`) is a sha256 over diff, PR title, PR body and expectation (`evals/fingerprint.ts` `caseContentHash`); a missing title or body equals an empty one. It is computed on every insert and update. It exists so `stale` is known without loading diffs. This differs from the plan, which had no such column.
- **EV-3** `stale` of a result is `current content_hash ≠ the hash the result ran on`; it is false when the case no longer exists (`evals/helpers.ts`, `contentHashes` in the repository).
- **EV-4** `eval_runs.snapshot` and `config` are everything the executor reads; together they can reach about 20 MB, so list queries name their columns (`runColumns`) and never select them.

## Cases

| Route | Behaviour |
|-------|-----------|
| `POST /findings/:id/eval-case` | accepted finding → `active` `must_find`; dismissed → `draft` `must_not_flag`. Idempotent: an existing case is returned first, whatever happened to the finding since |
| `GET /agents/:id/eval-cases` | summaries without diffs, newest first, with the last result |
| `POST /agents/:id/eval-cases` | new case, `active` at once |
| `GET` · `PUT` · `DELETE /eval-cases/:id` | `PUT` replaces content and keeps `draft` / `active` |
| `POST /eval-cases/:id/confirm` | draft → active; an active case is unchanged |
| `POST /eval-cases/:id/run` | one case, one trial, drafts included; answers after the model |

- **EV-5** From a finding: 409 `accept or dismiss the finding first` when neither is set; 409 `agent not found` when the review has no agent or it was deleted; 409 `finding no longer matches the PR diff` when the file has no patch or the range is not on the new side; 409 when the single-file diff is over the limit. Lines are normalised (swapped lines sorted, minimum 1).
- **EV-6** Hand-written or edited cases go through `validateCase` (`evals/diff.ts`): diff size, at least one readable file, the expected file in the diff, `end_line ≥ start_line`, lines on the new side. A problem is a 422 `ValidationError` with `field`. NUL characters are stripped from text before the database.
- **EV-7** Every write that depends on an agent's cases or runs first locks the agent row (`for no key update`, `EvalsRepository.lockAgent`): the active-case count stays exact under parallel requests, a dataset version is never assigned twice, and agent deletion leaves no case behind. `insertFromFinding` also uses `on conflict (source_finding_id) do nothing` and then reads the winner.

## Starting a run

`POST /agents/:id/eval-runs` with `{ trials }` (integer 1–5, `EvalRunInput`) → `EvalsService.startRun` → `EvalsRepository.startSetRun`, one transaction:

```mermaid
flowchart TD
  A["lock agent row"] --> B{"agent exists?"}
  B -->|no| N["404 Agent not found"]
  B -->|yes| C{"set run already running?"}
  C -->|yes| I["409 an eval run is already in progress"]
  C -->|no| D["read active cases, oldest first"]
  D --> E{"any?"}
  E -->|no| Z["409 no active cases"]
  E -->|yes| F["capture config: provider, model, strategy, prompt, enabled skills by name"]
  F --> G["fingerprint + dataset version + skills_changed"]
  G --> H["insert eval_runs status running, snapshot of the cases"]
  H --> R["200 EvalRunRecord at once; executor starts in the background"]
```

- **EV-8** `dataset_fingerprint` is the sha256 of the sorted case content hashes (order-independent, duplicates count). `dataset_version` is per agent, from 1: the version of an earlier set run with the same fingerprint, else the highest plus one. A single run has `null`.
- **EV-9** `skills_changed` is true when the previous set run had the same `agent_version` but a different `skills_hash` (id, name, version, body, trusted of the captured skills).
- **EV-10** `executions_total = cases × trials`. A partial unique index `eval_runs_one_active_uq` (one `running` set run per agent) backs the lock; a violation (`23505`) is also mapped to 409 `in_progress`.
- **EV-11** `POST /eval-cases/:id/run` uses `startSingleRun` the same way (`kind='single'`, `trials=1`, any status of case) and is not blocked by a set run. Single runs are not readable through the run routes (`getRun` filters `kind='set'`); the result is returned by the call itself.

## Execution (`evals/run-executor.ts`)

- **EV-12** Case × trial executions go through a `p-queue` with concurrency `EVAL_CONCURRENCY = 3` (`evals/constants.ts`). Before each execution the run must still be `running` in the database; that is how cancel and agent deletion stop it.
- **EV-13** One trial calls `reviewPullRequest` from `reviewer-core` with the run's captured config and the case's snapshot: parsed diff, `REVIEW_TASK_RULES` plus the PR title, PR body, skills rendered by `platform/skill-prompt.ts` `renderSkillsForPrompt`. The LLM is resolved inside the trial, so a missing key is that trial's error. No `agent_runs`, `reviews` or `run_traces` row is written.
- **EV-14** A failing trial is an outcome (`error` set, `passed: null`), not an exception. Error text is cut to 2000 chars (`MAX_ERROR_CHARS`); logs carry the error class, never its message.
- **EV-15** A case's result is inserted when its last trial settles. A case missing a trial (the run stopped) gets no result. If the run is gone (FK `23503`, agent deleted) the insert returns false and the executor stops.
- **EV-16** `finishRun` updates the totals only `where status = 'running'`; a cancelled or failed run is left as it is. An unexpected exception fails the run (`failRun`) with the error text.

## Scoring (`evals/scorer.ts`)

Code only; no model judges. A finding matches an expectation when it has the same file and shares at least one line (swapped lines are sorted); `whole_diff` matches everything. Only findings that survived the grounding gate are scored.

- **EV-17** Per trial, `must_find`: `tp=1` if at least one finding matches (several still count once), else `fn=1`; `must_not_flag`: `fp` = number of matching findings. `unlabelled` = kept findings that match nothing. Trial passes when `tp=1` / `fp=0`.
- **EV-18** Per case: every trial must pass to `passed`; an errored trial makes the case `errored`, and an errored case adds nothing to the metrics.
- **EV-19** Metrics use pooled counts, never an average of ratios: `recall = tp/(tp+fn)`, `precision = tp/(tp+fp)`, `citation_accuracy = kept/(kept+dropped)` (findings dropped by grounding are the invalid citations). A zero denominator is `null`.
- **EV-20** Run status: no scored case → `failed` (with the first case error); some errored → `partial`; else `completed`. `cost_usd` is the sum of the returned trials, `null` when one of them used an unpriced model or none returned.

## Statuses, cancel, reaper

`eval_runs.status`: `running`, `completed`, `partial`, `failed`, `cancelled`. Result status: `passed`, `failed`, `errored`.

- **EV-21** `POST /eval-runs/:id/cancel` sets `cancelled` and `duration_ms` only for a `running` **set** run in the workspace; any other state is left unchanged and the current run is returned (no error). 404 when the run does not exist or is a single run. Executions already in flight finish and no new ones start; a case whose trials all finished may still get its result row, but the run gets no metrics and EV-23 ignores it.
- **EV-22** `EvalsService.reapStaleRuns` runs on boot (`app.ts`, after the review reaper, own `try/catch`): every `running` run, set or single, becomes `failed` with `error` `Interrupted: the API restarted while the run was in progress`. Valid only with one API instance per DB.
- **EV-23** Last result of a case ignores `cancelled` runs (`lastResults`, `lastFullResult`).

## Reading

| Route | Notes |
|-------|-------|
| `GET /agents/:id/eval-runs?days=` | set runs, newest first; `days` is `7` / `30` / `90` |
| `GET /eval-runs/:id` | `EvalRunDetail`: run, captured config, results in snapshot order with trials and the case content of the run's own snapshot |
| `GET /eval-runs/compare?base=&target=` | both ids must be runs of one agent in `completed` / `partial`, else 409; the older run is the base, whatever the order |
| `GET /agents/:id/eval-dashboard?days=` | `days` `7` / `30` / `90`, default 30; limits history and trend only, not the latest run and its deltas |
| `GET /eval-dashboard` | per agent: active cases, running flag, latest run, recall series; plus the 20 most recent runs |

- **EV-24** Compare covers the cases present in both runs; `dataset_mismatch` is true when the dataset versions differ. `regressed` = passed → failed, `fixed` = failed → passed; metrics are pooled over the common cases. `config_changes` lists provider, model, strategy and skill differences; prompts are returned whole.
- **EV-25** Deltas of the latest run exist only for a `completed` latest run against the previous `completed` run of the same dataset version. A drop alert is raised per metric that fell by at least 1 percentage point (`ALERT_DROP_PP`, with a `1e-9` tolerance because 0.91 − 0.90 is not exact).
- **EV-26** The recall sparkline holds only runs of the latest run's dataset version, at most 10 points (`RECALL_SERIES_LENGTH`), so it never joins different case sets.

## Limits (`evals/constants.ts`)

| Limit | Value |
|-------|-------|
| Case diff | 204 800 bytes (200 KB, UTF-8) |
| Active cases per agent | 100 (409 on create, confirm and from-finding) |
| Trials per run | 1–5 |
| Concurrent executions per run | 3 |
| Stored error text | 2000 chars |
| Recent runs on the workspace dashboard | 20 |

Everything here is workspace-scoped through `getContext()`; the two routes that start paid executions have their own per-minute limit: 10 for `POST /eval-cases/:id/run`, 30 for `POST /agents/:id/eval-runs` (a run of all agents sends one request per agent).
