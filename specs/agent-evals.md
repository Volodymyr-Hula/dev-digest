<!-- spec-creator -->
# Spec: Agent evals (regression set for the product's reviewer agents)
Spec ID: SPEC-04
Status: approved
Supersedes: None (redefines the unused template tables `eval_cases` / `eval_runs` in `server/src/db/schema/eval.ts:7-37` and the unused eval contracts in `server/src/vendor/shared/contracts/{knowledge,eval-ci}.ts`; no spec covered them)
Modules: server, client (shared contract in `server/src/vendor/shared` + mirror in `client/src/vendor/shared`; `reviewer-core` and `mcp/` unaffected)

## Problem and user
The owner of a DevDigest reviewer agent changes its system prompt, model or linked skills and cannot tell whether the agent got better or worse. Today they re-run a review on some PR and compare findings by eye; the model is non-deterministic, the PR's diff may have changed since, and past accept/dismiss decisions are not reused. Regressions (a bug class no longer found, a false positive that returned, citations that point outside the diff) are noticed only later, on real PRs.

## Terms
- **Case**: one frozen diff (plus optional PR title and body) with exactly one expectation.
- **Expectation**: `must_find` (file + line range) or `must_not_flag` (file + line range, or the whole diff).
- **Draft / active case**: a draft waits for the user's confirmation and never takes part in a set run.
- **Trial**: one execution of the agent on one case. **Set run**: all active cases × trials. **Single-case run**: one case, one trial.
- **Grounding pass rate**: share of the agent's findings whose citation survives the grounding gate. The designs and the contract field call it *citation accuracy*; it is the same metric. A finding the gate drops is an **invalid citation**.
- **Prompt version**: the agent's `version` number.
- **Dataset version**: a per-agent integer that identifies the content of the active case set used by a run.

### Scoring rule
Scoring is code only and runs on the findings kept by the grounding gate.

- A finding **matches** an expectation when its file path equals the expectation's file path and the two inclusive line ranges share at least one line. For a whole-diff `must_not_flag`, every kept finding matches.
- **TP**: a trial of a `must_find` case with at least one matching finding (counted once). **FN**: such a trial with none.
- **FP**: each finding that matches a `must_not_flag` expectation.
- **Unlabelled**: each kept finding that matches no expectation of its case. It changes no metric.
- `recall = TP / (TP + FN)`, `precision = TP / (TP + FP)`, `grounding pass rate = kept / (kept + dropped)`. Counts are pooled over all scored cases and trials. A zero denominator gives "no value", not 0 or 1.
- A `must_find` trial passes when it is a TP; a `must_not_flag` trial passes when it has no FP. A case passes when all its trials pass.

### Known limits of the scoring rule
- It checks location, not meaning: a different problem reported on the same lines counts as found.
- The right problem reported on a neighbouring line, or in another file, counts as missed.
- A finding with a very wide line range matches easily; severity, category and title are not compared.
- Precision covers only labelled places. Noise elsewhere shows in the unlabelled count, not in precision.
- An agent that reports nothing has recall 0 and no precision value; precision alone must not be read as quality.
- A finding on a `must_not_flag` place that grounding drops is an invalid citation, not an FP.
- Grounding looks at new-side lines only, so problems in deleted code cannot be expressed as cases.

## Goals / Non-goals
### Goals
- **G-01** A labelled finding becomes an eval case in one click, plus one confirmation for `must_not_flag`.
- **G-02** A case can be written by hand for a problem the agent has never reported.
- **G-03** Two runs with the same dataset version and different configurations differ only by the configuration and model randomness: inputs are frozen per run.
- **G-04** Recall, precision, grounding pass rate and invalid-citation count are computed without any model call.
- **G-05** The user can see what changed between two runs (model, prompt, skills) and which cases it affected.
- **G-06** Numbers from different case sets are never shown as comparable without a warning.
- **G-07** No model spend starts without the user seeing the number of agent executions first, or explicitly running one case.

### Non-goals
- Evals for skills as owners. `owner_kind` keeps its `skill` value, but only `agent` is served; a skill's effect is measured through an agent that links it.
- Measuring repo-intel, PR intent or project-context documents: they are left out of eval input so that runs stay reproducible (IN-13).
- LLM-as-judge or any semantic matching.
- Comparing runs of two different agents.
- The repo's own `evals/` package and its CI workflow; they test Claude Code skills and agents, not product reviewers.
- "Learn" and "Reply to author" on the finding card, the Stats and CI tabs, and the sidebar items shown in the designs but not built.
- Scheduled or CI-triggered runs, and MCP exposure.

## User stories
- **US-01** As an agent owner, I want to turn an accepted or dismissed finding into an eval case, so that my review decisions become regression checks. (Goals: G-01)
- **US-02** As an agent owner, I want to write and edit cases by hand, so that incidents from other PRs and bugs the agent misses are in the set. (Goals: G-02)
- **US-03** As an agent owner, I want to run the agent on a frozen set of cases, so that the result depends only on the configuration I test. (Goals: G-03, G-07)
- **US-04** As an agent owner, I want code-computed metrics and the number of invalid citations, so that I can trust and explain the numbers. (Goals: G-04)
- **US-05** As an agent owner, I want a run history with the configuration, dataset version and cost of each run, so that I can trace every number. (Goals: G-05)
- **US-06** As an agent owner, I want to compare two runs, so that I can decide whether a change is an improvement. (Goals: G-05, G-06)
- **US-07** As an agent owner, I want a trend chart of the metrics, so that I notice a regression. (Goals: G-06)
- **US-08** As a workspace owner, I want a dashboard over all agents, so that I see the latest runs and their status in one place. (Goals: G-05, G-07)
- **US-09** As an agent owner, I want proof that the metrics react to prompt quality, so that I can rely on the harness. (Goals: G-04)

## Acceptance criteria (EARS)
### US-01 — finding to case
- **AC-001** [ubiquitous] The expanded finding card shall show a "Turn into eval case" button next to Accept and Dismiss. (Sources: IN-01, IN-02)
- **AC-002** [state] While a finding is neither accepted nor dismissed, the finding card shall render the button disabled with the hint "Accept or dismiss first". (Sources: IN-21, D-01)
- **AC-003** [event] When the user clicks the button on an accepted finding, the API shall create an active `must_find` case with the finding's file and line range for the agent that produced the finding. (Sources: IN-01)
- **AC-004** [event] When the user clicks the button on a dismissed finding, the API shall create a draft `must_not_flag` case with the finding's file and line range for the agent that produced the finding. (Sources: IN-01)
- **AC-005** [event] When the API creates a case from a finding, the API shall store in the case its own copy of the diff of the finding's file. (Sources: IN-15, IN-30)
- **AC-006** [event] When the API creates a case from a finding, the API shall store in the case the PR title and body as they are at that moment. (Sources: IN-13)
- **AC-007** [event] When a `must_not_flag` draft is created from a finding, the PR page shall open the Case Editor on that draft. (Sources: IN-01, D-02)
- **AC-008** [state] While a case created from the finding exists, the finding card shall show "View eval case" in place of "Turn into eval case". (Sources: IN-21, D-01)
- **AC-009** [unwanted] If a create request arrives for a finding that already has a case, then the API shall return the existing case without creating another one. (Sources: IN-21)
- **AC-010** [unwanted] If the finding's file is missing from the PR's current diff or its lines do not intersect that diff, then the API shall reject the request with 409 and the reason "finding no longer matches the PR diff". (Sources: IN-30, D-03)
- **AC-011** [unwanted] If the finding has no agent or its agent no longer exists, then the API shall reject the request with 409 and the reason "agent not found". (Sources: IN-30, D-03)
- **AC-012** [unwanted] If the finding is neither accepted nor dismissed, then the API shall reject the create request with 409. (Sources: IN-21)
- **AC-013** [event] When the user confirms a draft case, the API shall change its status to active. (Sources: IN-01)
- **AC-014** [event] When the source finding, its review or its PR is deleted, the API shall keep the case. (Sources: IN-01, IN-30)

### US-02 — Case Editor
- **AC-020** [event] When the user clicks "New eval case" on the Evals tab, the Evals tab shall open an empty Case Editor. (Sources: IN-01, IN-06)
- **AC-021** [ubiquitous] The Case Editor shall provide fields for name, diff, PR title, PR body, notes, expectation type, file, start line and end line. (Sources: IN-01, IN-12, IN-07)
- **AC-022** [event] When the diff text changes, the Case Editor shall offer the file paths found in that diff as the choices of the file field. (Sources: IN-01, D-05)
- **AC-023** [optional] Where the expectation type is `must_not_flag`, the Case Editor shall offer a "Whole diff" choice in place of a file and line range. (Sources: IN-12, D-06)
- **AC-024** [ubiquitous] The Case Editor shall show the stored expectation as read-only JSON next to the form fields. (Sources: IN-12)
- **AC-025** [event] When the user saves a valid hand-written case, the API shall store it as active. (Sources: IN-01)
- **AC-026** [event] When the user saves an edited case, the API shall keep the case's draft or active status. (Sources: IN-01)
- **AC-027** [event] When a pasted diff has `---` / `+++` file headers without `diff --git` lines, the API shall recognise every file in it. (Sources: IN-07, IN-30, D-04)
- **AC-028** [unwanted] If no changed file can be read from the diff, then the API shall reject the save with 422 naming the diff field. (Sources: IN-30, D-04)
- **AC-029** [unwanted] If the expectation's file is not in the diff, its start line is greater than its end line, or its range does not intersect the diff's new-side lines, then the API shall reject the save with 422 naming the invalid field. (Sources: IN-30, D-05)
- **AC-030** [unwanted] If a save is rejected, then the Case Editor shall stay open with the user's input unchanged. (Sources: D-07)
- **AC-031** [event] When the user closes the Case Editor with unsaved changes, the Case Editor shall ask for confirmation before discarding them. (Sources: D-07)
- **AC-032** [event] When the user clicks delete on a case, the Evals tab shall ask for confirmation before sending the delete request. (Sources: IN-06, D-08)
- **AC-033** [event] When a case is deleted, the API shall keep the results and metrics of every past run that used it. (Sources: IN-01, D-08)
- **AC-034** [ubiquitous] The Case Editor shall show the "Run on save" switch turned off each time it opens. (Sources: IN-24, D-09)
- **AC-035** [complex] While "Run on save" is on, when a save succeeds, the Case Editor shall start one single-case run of that case. (Sources: IN-07, IN-24)
- **AC-036** [state] While the Case Editor has unsaved changes, the Case Editor shall render "Run case" disabled. (Sources: D-09)

### US-03 — running
- **AC-040** [event] When the user clicks "Run all evals" or "Run eval", the page shall show a confirmation with the number of active cases, a trials choice from 1 to 5 preset to 1, and the resulting number of agent executions. (Sources: IN-16, IN-24, D-10)
- **AC-041** [event] When the API accepts `POST /agents/:id/eval-runs`, the API shall store in the run a snapshot of every active case (id, name, diff, PR title and body, expectation). (Sources: IN-01)
- **AC-042** [event] When the API accepts `POST /agents/:id/eval-runs`, the API shall store in the run the agent version, provider, model, strategy, system prompt, and the id, name, version and body of each enabled linked skill in prompt order. (Sources: IN-01, IN-19)
- **AC-043** [ubiquitous] The eval run shall take all of its inputs from the run's stored snapshot and configuration. (Sources: IN-01)
- **AC-044** [event] When a case or linked skill is changed or deleted, or the agent is changed, while a run is in progress, the eval run shall finish with the inputs captured at its start. (Sources: IN-01)
- **AC-045** [ubiquitous] The eval run shall give the agent only the captured system prompt and skills and the case's diff, PR title and PR body. (Sources: IN-13)
- **AC-046** [event] When a run starts with the same active case content as an earlier run of the agent, the API shall assign it that run's dataset version. (Sources: IN-01, IN-17)
- **AC-047** [event] When a run starts with active case content that no earlier run of the agent used, the API shall assign it the agent's highest dataset version plus one. (Sources: IN-01, IN-17)
- **AC-048** [unwanted] If the agent has no active cases, then the API shall reject the run request with 409 and the reason "no active cases". (Sources: D-11)
- **AC-049** [unwanted] If the agent already has an eval run in progress, then the API shall reject the run request with 409. (Sources: IN-25)
- **AC-050** [state] While a run is in progress, the Evals tab shall show the number of finished executions out of the total. (Sources: IN-25, D-12)
- **AC-051** [event] When the user clicks Cancel on a run in progress, the API shall start no further executions of that run. (Sources: IN-25)
- **AC-052** [event] When a run is cancelled, the API shall store it with status `cancelled` and no metrics. (Sources: IN-25)
- **AC-053** [event] When the API starts and finds an eval run left in progress by an earlier process, the API shall mark it `failed`. (Sources: IN-25)
- **AC-054** [event] When every case of a run is scored, the API shall store the run with status `completed`. (Sources: IN-18)
- **AC-055** [unwanted] If any trial of a case ends in an error (timeout, provider error, invalid model output), then the API shall record that case as errored with the error message. (Sources: IN-18)
- **AC-056** [unwanted] If some cases of a run are errored and at least one is scored, then the API shall store the run with status `partial` and metrics over the scored cases only. (Sources: IN-18)
- **AC-057** [unwanted] If all cases of a run are errored, then the API shall store the run with status `failed` and no metrics. (Sources: IN-18)
- **AC-058** [event] When the user clicks the run control of one case, the API shall execute that case once with the agent's current configuration. (Sources: IN-06, IN-07, IN-23)
- **AC-059** [ubiquitous] The API shall leave single-case runs out of the run history, trend, dashboard and comparison. (Sources: IN-23)
- **AC-060** [ubiquitous] The API shall leave eval runs out of PR run history, PR cost and agent review statistics. (Sources: IN-30)
- **AC-061** [event] When an agent is deleted, the API shall delete its eval cases, runs and results. (Sources: IN-28)
- **AC-062** [event] When an agent with an eval run in progress is deleted, the API shall start no further executions of that run. (Sources: IN-25, IN-28)

### US-04 — metrics
- **AC-070** [event] When a `must_find` case has a kept finding in the same file with an overlapping line range, the scorer shall count one true positive for that trial. (Sources: IN-01)
- **AC-071** [event] When a `must_find` case has no such finding, the scorer shall count one false negative for that trial. (Sources: IN-01)
- **AC-072** [event] When a kept finding matches a `must_not_flag` expectation, the scorer shall count one false positive. (Sources: IN-01, IN-11)
- **AC-073** [event] When a kept finding matches no expectation of its case, the scorer shall count it as unlabelled without changing recall or precision. (Sources: IN-11)
- **AC-074** [ubiquitous] The scorer shall make no model call. (Sources: IN-01)
- **AC-075** [event] When a run is scored, the API shall store its invalid-citation count with the file, line range and drop reason of each dropped finding. (Sources: IN-01, IN-30)
- **AC-076** [unwanted] If a metric's denominator is zero, then the API shall return `null` for that metric. (Sources: D-13)
- **AC-077** [state] While a metric is `null`, the page that shows it shall render "—". (Sources: D-13)
- **AC-078** [ubiquitous] The Evals tab shall show the latest completed or partial run's recall, precision, citation accuracy, invalid-citation count, unlabelled count and passed/total cases. (Sources: IN-01, IN-06, IN-11)
- **AC-079** [ubiquitous] The Evals tab shall list every case with its name, expectation type, draft or active status and last result. (Sources: IN-01, IN-06)
- **AC-080** [state] While a case's content differs from the content used in its last result, the Evals tab shall mark that result "edited since last run". (Sources: D-14)
- **AC-081** [event] When the user opens a case's last result, the Case Editor shall show each finding the agent returned with its outcome: matched, false positive, unlabelled or invalid citation. (Sources: IN-07, D-15)

### US-05 — history
- **AC-090** [ubiquitous] The run history shall show for each set run its start time, status, model, prompt version, dataset version, trials, the three metrics, passed/total cases and cost, newest first. (Sources: IN-01, IN-04)
- **AC-091** [state] While two consecutive runs have the same prompt version and different skills, the run history shall mark the newer one "skills changed". (Sources: IN-19, D-16)
- **AC-092** [unwanted] If any model response of a run has no known price, then the run history shall show "—" as that run's cost. (Sources: IN-30, D-17)
- **AC-093** [event] When the user opens a run, the page shall show its per-case results from the run's own snapshot. (Sources: IN-01)
- **AC-094** [event] When the user chooses 7, 30 or 90 days on the agent dashboard page, the page shall limit the history and trend to runs started in that period. (Sources: IN-04, IN-26)
- **AC-095** [event] When the agent dashboard page opens without a chosen period, the page shall use 30 days. (Sources: IN-04, IN-26)

### US-06 — comparison
- **AC-100** [state] While exactly two runs with status `completed` or `partial` are selected, the run history shall enable the Compare button. (Sources: IN-04, D-18)
- **AC-101** [event] When the user clicks Compare, the page shall show the older run as the base and the newer run as the target. (Sources: IN-05)
- **AC-102** [ubiquitous] The comparison shall compute recall, precision and citation accuracy of both runs, and their deltas in percentage points, over the cases that have identical content in both snapshots and are scored in both runs. (Sources: IN-17, IN-18)
- **AC-103** [unwanted] If the two runs have different dataset versions, then the comparison shall show a warning with both dataset versions and the number of common cases used. (Sources: IN-01, IN-17)
- **AC-104** [unwanted] If the two runs have no common scored cases, then the comparison shall show the warning without metrics and deltas. (Sources: IN-17)
- **AC-105** [unwanted] If either run is `partial`, then the comparison shall show the number of errored cases of that run. (Sources: IN-18)
- **AC-106** [ubiquitous] The comparison shall show each run's model, prompt version, dataset version, trials and full-run cost. (Sources: IN-01, IN-05)
- **AC-107** [ubiquitous] The comparison shall show a line diff of the two stored system prompts. (Sources: IN-05, IN-26)
- **AC-108** [ubiquitous] The comparison shall list changes of provider, model, strategy and skills (added, removed, reordered, changed version) between the two stored configurations. (Sources: IN-19, IN-26)
- **AC-109** [state] While the two stored configurations are identical, the comparison shall show "No configuration changes". (Sources: D-19)
- **AC-110** [ubiquitous] The comparison shall list the common cases that passed in the base and fail in the target separately from those that failed in the base and pass in the target. (Sources: IN-26)
- **AC-111** [ubiquitous] The comparison shall show the cost delta in a neutral colour. (Sources: D-20)

### US-07 — trend
- **AC-120** [ubiquitous] The metric trend chart shall plot recall, precision and citation accuracy of each `completed` or `partial` set run in chronological order. (Sources: IN-01, IN-04)
- **AC-121** [ubiquitous] The metric trend chart shall use a vertical axis from 0 to 1. (Sources: D-21)
- **AC-122** [event] When the user points at or focuses a run on the chart, the chart shall show a tooltip with its model, prompt version, dataset version, cost and number of trials. (Sources: IN-01)
- **AC-123** [event] When two neighbouring runs have different dataset versions, the chart shall break the lines between them. (Sources: IN-01, IN-17)
- **AC-124** [event] When two neighbouring runs have different dataset versions, the chart shall label the break "Case set changed: vA → vB". (Sources: IN-01, IN-17)
- **AC-125** [state] While a run is `partial`, the chart shall draw its points with a marker different from the markers of completed runs. (Sources: IN-18)
- **AC-126** [unwanted] If a run has no value for a metric, then the chart shall leave a gap for that metric. (Sources: D-13, D-21)
- **AC-127** [event] When the latest completed run has a metric at least 1 percentage point below the previous completed run with the same dataset version, the agent dashboard page shall show a banner naming the metric, the drop and the prompt version. (Sources: IN-04, IN-26, D-22)
- **AC-128** [unwanted] If no earlier completed run has the same dataset version, then the metric cards shall show no delta. (Sources: IN-17, D-22)

### US-08 — Eval Dashboard
- **AC-130** [ubiquitous] The sidebar shall show an "Eval Dashboard" item in the Skills Lab section. (Sources: IN-01, IN-03)
- **AC-131** [ubiquitous] The Eval Dashboard shall list every agent of the workspace with its model and its latest completed or partial run: prompt version, time, passed/total cases, the three metrics and a recall sparkline. (Sources: IN-03)
- **AC-132** [state] While an agent has no such run, the Eval Dashboard shall show "No runs yet" in that agent's row. (Sources: D-11)
- **AC-133** [ubiquitous] The Eval Dashboard shall list the 20 most recent set runs across all agents with agent name, time, prompt version, dataset version, status, metrics and passed/total cases. (Sources: IN-01, IN-03, D-23)
- **AC-134** [event] When the user clicks an agent row, the Eval Dashboard shall open that agent's dashboard page. (Sources: IN-03, IN-04)
- **AC-135** [event] When the user clicks "Run all agents", the Eval Dashboard shall show a confirmation that lists the agents to run, the trials choice and the total number of agent executions. (Sources: IN-03, IN-24)
- **AC-136** [event] When the user confirms "Run all agents", the Eval Dashboard shall start one set run for each enabled agent that has active cases and no run in progress. (Sources: IN-03, IN-24, D-24)
- **AC-137** [unwanted] If some of these runs cannot start, then the Eval Dashboard shall name each such agent with the reason. (Sources: D-24)
- **AC-138** [unwanted] If eval data fails to load, then the page that requested it shall show an inline error with a Retry button. (Sources: D-25)
- **AC-139** [event] When the user clicks "View full dashboard" on the Evals tab, the app shall open that agent's dashboard page. (Sources: IN-06)

### US-09 — sensitivity test
- **AC-150** [event] When the sensitivity test is done, its record shall list three set runs of one agent (baseline prompt, changed prompt, deliberately bad prompt) with the same dataset version, model, skills and 3 trials. (Sources: IN-01, IN-22)
- **AC-151** [event] When the sensitivity test is done, the run with the deliberately bad prompt shall have a lower recall than the baseline run. (Sources: IN-01, IN-22)
- **AC-152** [ubiquitous] The sensitivity test record shall state, for the changed and the bad prompt, the metric change expected before the run next to the measured one. (Sources: IN-01, IN-22)

## Edge cases
- **EC-01** Finding not yet accepted or dismissed → AC-002, AC-012.
- **EC-02** Double click, or two tabs, on "Turn into eval case" → AC-009.
- **EC-03** PR received new commits after the review, so the finding no longer fits the diff → AC-010.
- **EC-04** Seeded review without an agent, or a deleted agent → AC-011.
- **EC-05** The user flips accept/dismiss after the case was created → the case stays as it is; the user edits it: AC-008, AC-026.
- **EC-06** Pasted text is not a diff, or holds only deletions, binaries or renames → AC-028.
- **EC-07** Multi-file paste without `diff --git` lines → AC-027.
- **EC-08** Case edited, deleted or confirmed while a run is in progress → AC-044.
- **EC-09** Skill text changed without a new agent version → AC-042, AC-091, AC-108.
- **EC-10** Agent reports nothing on every case → AC-071, AC-076.
- **EC-11** Set has only `must_not_flag` cases → recall has no value: AC-076, AC-077.
- **EC-12** Several findings match one `must_find` expectation → one TP; none of them is FP or unlabelled: AC-070.
- **EC-13** Provider fails for some or all cases → AC-055, AC-056, AC-057.
- **EC-14** API restarts during a run → AC-053.
- **EC-15** Runs with different case sets on one chart or in one comparison → AC-103, AC-104, AC-123, AC-124.
- **EC-16** Same dataset version, but one run is partial → AC-102, AC-105.
- **EC-17** Cost unknown for the model → AC-092.
- **EC-18** Cases added and then removed, so the set returns to an earlier content → the earlier dataset version is reused: AC-046.
- **EC-19** Agent is deleted, possibly with an eval run in progress → AC-061, AC-062.

## Non-functional requirements
- **NFR-01** [limits] A case diff is at most 200 KB; an agent has at most 100 active cases; a save over either limit is rejected with a message that names the limit. (Sources: IN-27)
- **NFR-02** [performance] `POST /agents/:id/eval-runs` answers with the run id without waiting for any model call. (Sources: IN-01, IN-25)
- **NFR-03** [performance] An open eval page reflects a status or progress change within 5 s without a reload. (Sources: IN-25)
- **NFR-04** [reliability] No automated test of this feature calls a real model. Tests cover at least: the scoring rule (AC-070…AC-074), the snapshot (AC-044), and equality of the contract copies (NFR-05). (Sources: IN-01)
- **NFR-05** [reliability] The eval contracts in `server/src/vendor/shared` and `client/src/vendor/shared` are identical, and an automated test fails when they differ. (Sources: IN-01, IN-14)
- **NFR-06** [reliability] The optional integration test (migrations apply, eval routes answer) is skipped, not failed, where Docker is not available. (Sources: IN-01)
- **NFR-07** [accessibility] Status, pass/fail and delta direction are conveyed by text or icon in addition to colour; everything in the chart tooltip is also available in the run history. (Sources: D-26)
- **NFR-08** [accessibility] Both modals trap focus, close on Escape (subject to AC-031) and return focus to the control that opened them. (Sources: D-26)
- **NFR-09** [i18n] Every user-facing string comes from the messages catalogue; the existing `eval` namespace is extended. (Sources: IN-30)
- **NFR-10** [security] Diffs, PR text and finding text are rendered as text, never as raw HTML. (Sources: IN-30)
- **NFR-11** [observability] The server logs run id, agent id, status, counts, duration and cost, and does not log diffs, prompts or model output. (Sources: IN-30)

## Module contracts
Shapes describe data, not code. All routes are scoped to the workspace; an unknown id answers 404.

| ID | Producer → consumer | Channel (route, shared contract, MCP tool, DB table) | Data (fields, shape) | New / changed / existing | ACs |
|----|----------------------|--------------------------------------------------------|----------------------|--------------------------|-----|
| C-01 | server ↔ client | shared contract `EvalExpectation` | `{ type: must_find, file, start_line, end_line }` or `{ type: must_not_flag, file, start_line, end_line }` or `{ type: must_not_flag, whole_diff: true }` | new | AC-021…AC-029, AC-070…AC-073 |
| C-02 | server ↔ client | shared contracts `EvalCase`, `EvalCaseInput` | id, owner_kind, owner_id, name, status `draft \| active`, input_diff, input_meta `{ title, body }`, expected_output = C-01, notes, source_finding_id (nullable), last_result (nullable). `input_files` is not used | changed | AC-003…AC-036, AC-079, AC-080 |
| C-03 | server → client | shared contract `EvalRunRecord` (one set run) | id, agent_id, agent_name, status `running \| completed \| partial \| failed \| cancelled`, ran_at, duration_ms, agent_version, provider, model, dataset_version, trials, executions_done, executions_total, recall, precision, citation_accuracy (each nullable), invalid_citations, unlabelled, cases_passed, cases_scored, cases_errored, cases_total, cost_usd (nullable), skills_changed, error (nullable) | changed (was one case) | AC-041…AC-057, AC-078, AC-090…AC-092 |
| C-04 | server → client | shared contract `EvalRunDetail` | C-03 + configuration `{ provider, model, strategy, system_prompt, skills: [{ id, name, version, body }] }` + results: per case snapshot and per trial findings with outcome, dropped findings with reason, error, duration, cost | new | AC-042, AC-075, AC-081, AC-093 |
| C-05 | server → client | shared contract `EvalComparison` | base and target (C-03), common_cases, dataset_mismatch, metrics of both on common cases, deltas, prompts, configuration changes, regressed cases, fixed cases | new | AC-101…AC-110 |
| C-06 | server → client | shared contract `EvalDashboard` | workspace: agent rows (latest run, recall series) + 20 recent runs; agent: latest run, deltas (nullable), trend points, runs, alert `{ metric, drop, agent_version }[]` | changed | AC-094, AC-120…AC-133 |
| C-07 | client → server | `POST /findings/:id/eval-case` | no body → C-02 | new | AC-003…AC-012 |
| C-08 | client ↔ server | `GET`, `POST /agents/:id/eval-cases`; `GET`, `PUT`, `DELETE /eval-cases/:id`; `POST /eval-cases/:id/confirm` | C-02 | new | AC-013, AC-020…AC-033, AC-079 |
| C-09 | client → server | `POST /eval-cases/:id/run` | no body → single-case result | new | AC-035, AC-058, AC-059 |
| C-10 | client → server | `POST /agents/:id/eval-runs`; `POST /eval-runs/:id/cancel` | `{ trials: 1…5 }` → C-03 with status `running` | new | AC-040…AC-052, AC-136 |
| C-11 | server → client | `GET /agents/:id/eval-runs?days=`; `GET /eval-runs/:id`; `GET /eval-runs/compare?base=&target=`; `GET /agents/:id/eval-dashboard?days=`; `GET /eval-dashboard` | C-03 list, C-04, C-05, C-06 | new | AC-090…AC-139 |
| C-12 | server → client | finding DTO | id of the case created from the finding (nullable) | changed | AC-008 |
| C-13 | server | tables `eval_cases`, `eval_runs`, `eval_run_results` | `eval_cases` gains status, source finding (kept without the finding) and timestamps; `eval_runs` becomes a set run with snapshot, configuration, dataset version, status and totals; per-case rows move to the new `eval_run_results`, which survives deletion of the case; all three are deleted with the agent | changed + new | AC-014, AC-033, AC-041, AC-042, AC-061 |
| C-14 | reviewer-core → server | `reviewPullRequest` outcome | kept findings, dropped findings with reasons, cost (`reviewer-core/src/review/run.ts:98-116`) | existing | AC-045, AC-075 |

**Mirror and effects.** C-01…C-06 and C-12 change `server/src/vendor/shared` and must be mirrored in `client/src/vendor/shared`. The files that hold the template eval contracts today (`contracts/knowledge.ts`, `contracts/eval-ci.ts`) already differ between the copies in unrelated CI and agent contracts, so the eval contracts need a file of their own for NFR-05 to be checkable. `reviewer-core` and `mcp/` use none of the eval contracts. The existing contract test (`server/test/contracts.test.ts:209-219`) covers the template `EvalRun` and changes with it.

## Inputs and provenance
| ID | Kind | Reference | What it contributed |
|----|------|-----------|---------------------|
| IN-01 | user request | `/spec-creator` arguments, 2026-12-13 | scope, routes, scoring rule, tests, Case Editor, chart, sensitivity test |
| IN-02 | design PNG | `specs/agent-evals/01-finding-card.png` | button placement |
| IN-03 | design PNG | `specs/agent-evals/02-eval-dashboard.png` | workspace dashboard |
| IN-04 | design PNG | `specs/agent-evals/03-agent-dashboard.png` | agent dashboard page, trend, history |
| IN-05 | design PNG | `specs/agent-evals/04-compare-runs.png` | comparison modal |
| IN-06 | design PNG | `specs/agent-evals/05-agent-evals-tab.png` | Evals tab in the agent editor |
| IN-07 | design PNG | `specs/agent-evals/06-case-editor.png` | Case Editor |
| IN-11 | user answer | Q&A round 1 | unlabelled findings: separate count, not FP |
| IN-12 | user answer | Q&A round 1 | form with one expectation per case; JSON read-only; whole-diff `must_not_flag` |
| IN-13 | user answer | Q&A round 1 | isolated run input |
| IN-14 | user answer | Q&A round 1 | `eval_runs` = set run, new `eval_run_results`, contracts extended in both copies |
| IN-15 | user answer | Q&A round 2 | case keeps the diff of the finding's file only |
| IN-16 | user answer | Q&A round 2 | trials 1–5, default 1, pooled metrics, all trials must pass |
| IN-17 | user answer | Q&A round 2 | dataset mismatch: warning, deltas on common cases, broken line |
| IN-18 | user answer | Q&A round 2 | `partial` and `failed` rules |
| IN-19 | user answer | Q&A round 3 | full configuration snapshot in the run; agent version rules unchanged |
| IN-20 | user answer | Q&A round 3 | Promote postponed |
| IN-21 | user answer | Q&A round 3 | button disabled before a decision; one case per finding; "View eval case" |
| IN-22 | user answer | Q&A round 3 | sensitivity test by hand with a real model, 3 trials, recall criterion, written record |
| IN-23 | user answer | Q&A round 4 | single-case runs stay out of history |
| IN-24 | user answer | Q&A round 4 | confirmation with execution count; Run on save off by default |
| IN-25 | user answer | Q&A round 4 | one run per agent, progress, Cancel, failed after restart |
| IN-26 | user answer | Q&A round 4 | drop banner, period filter, prompt diff and per-case breakdown accepted |
| IN-27 | user answer | Q&A round 5 | limits: 200 KB per diff, 100 active cases per agent |
| IN-28 | user answer | Q&A round 5 | deleting an agent deletes its eval data; spec approved |
| IN-30 | code, researcher reports | facts below | existing behaviour the spec builds on |

Facts behind IN-30:
- `pr_files` patches are deleted and re-inserted on PR refresh (`server/src/modules/pulls/routes.ts:215`); reviews store neither diff nor head SHA.
- Accept and dismiss exclude each other; repeating one is not an undo (`server/src/modules/reviews/repository/review.repo.ts:126,138`).
- Grounding keeps a finding when its file is in the diff and its lines intersect new-side lines (`reviewer-core/src/grounding.ts`); dropped findings are returned with reasons, but today only reach the trace log (`reviewer-core/src/review/run.ts:203-205`).
- Linking a skill does not change the agent version (`server/src/modules/agents/service.ts:169`); the version snapshot holds skill ids only (`server/src/modules/agents/repository.ts:159-176`).
- The diff parser never rejects input, skips files without a `+++` path, and starts a new file only at `diff --git` (`server/src/adapters/git/diff-parser.ts:33-45,78`).
- Cost is null when a model has no known price (`server/src/adapters/llm/pricing.ts:41`).
- The request body limit is 1 MiB (`server/src/app.ts:50`).
- The line chart component starts its axis at 0.6, draws missing values as 0 and has no tooltip (`client/src/vendor/ui/charts/LineChart.tsx`).
- The eval messages namespace exists and is unused (`client/messages/en/eval.json`); the sidebar has no eval item (`client/src/vendor/ui/nav.ts:21-37`).

Design findings from the analysis:
| ID | Kind | Design (IN-NN, screen) | Finding | Resolved in |
|----|------|--------|---------|-------------|
| D-01 | gap | IN-02 | Button shown on an undecided finding; no state after conversion | AC-002, AC-008 |
| D-02 | gap | IN-02 | No confirmation step for a `must_not_flag` draft | AC-007, AC-013 |
| D-03 | corner case | IN-02 | Finding no longer fits the diff; agent missing | AC-010, AC-011 |
| D-04 | corner case | IN-07 | Sample diff has no `diff --git` line; invalid paste not shown | AC-027, AC-028 |
| D-05 | gap | IN-07 | Expectation may name a file or lines outside the diff | AC-022, AC-029 |
| D-06 | gap | IN-06, IN-07 | `must_not_flag` not expressible; `empty []` only means "no findings at all" | AC-023, C-01 |
| D-07 | gap | IN-07 | No rejected-save or unsaved-changes state | AC-030, AC-031 |
| D-08 | gap | IN-06 | Delete has no confirmation; effect on old runs unclear | AC-032, AC-033 |
| D-09 | UX | IN-07 | Run on save is on by default; Run case on unsaved input is ambiguous | AC-034, AC-036 |
| D-10 | gap | IN-04, IN-06 | No trials control and no cost warning | AC-040 |
| D-11 | gap | IN-03, IN-06 | No empty states (no cases, no runs) | AC-048, AC-132 |
| D-12 | gap | IN-04, IN-06 | No progress, cancel or status display | AC-050, AC-051, AC-090 |
| D-13 | corner case | IN-04, IN-06 | A metric may have no value | AC-076, AC-077, AC-126 |
| D-14 | corner case | IN-06 | Last result becomes stale after an edit | AC-080 |
| D-15 | gap | IN-07 | A failed case does not show what the agent returned | AC-081 |
| D-16 | contract | IN-04 | "v7" hides a skill change | AC-091, C-03 |
| D-17 | corner case | IN-04 | Unknown cost | AC-092 |
| D-18 | gap | IN-04 | Compare with 0, 1 or 3+ selected, or with a failed run | AC-100 |
| D-19 | corner case | IN-05 | Two runs of one configuration | AC-109 |
| D-20 | UX | IN-05 | A cost increase is shown in green, like an improvement | AC-111 |
| D-21 | corner case | IN-04 | Axis starts at 0.6: a bad prompt would fall off the chart | AC-121, AC-126 |
| D-22 | corner case | IN-04 | Delta and banner have no meaning across case sets; "a new false positive slipped in" is a guess | AC-127, AC-128 |
| D-23 | gap | IN-03 | Recent runs have no status and no column headers | AC-133 |
| D-24 | gap | IN-03 | Run all agents: disabled agents, agents without cases, partial start | AC-136, AC-137 |
| D-25 | gap | all | No loading or error states | AC-138 |
| D-26 | UX | all | Information by colour only; tooltip not reachable by keyboard | NFR-07, NFR-08, AC-122 |
| D-27 | gap | IN-05 | Promote has no defined meaning or API | UX-05 |
| D-28 | gap | IN-07 | "Files" tab has no purpose when the agent gets only the diff | UX-06 |

## Untrusted inputs
| Input | Enters at | Sink (LLM prompt, rendered DOM, SQL, file path, shell, log) | Required handling | ACs |
|-------|-----------|--------------------------------------------------------------|-------------------|-----|
| Pasted or copied diff | Case Editor, finding conversion | LLM prompt, DOM, DB | size limit; must parse; passed to the model as delimited untrusted data like in a normal review; rendered as text; file paths are compared as strings and never opened | AC-027…AC-029, AC-045, NFR-01, NFR-10 |
| PR title and body | finding conversion, Case Editor | LLM prompt, DOM | delimited untrusted data; rendered as text | AC-006, AC-045, NFR-10 |
| Skill bodies marked untrusted | run configuration snapshot | LLM prompt, DOM | keep the trusted/untrusted wrapping that a normal review applies | AC-042, NFR-10 |
| Model output (findings, reasons) | eval run | scorer, DOM, DB | validated against the review contract; invalid output makes the case errored; never interpreted as an instruction or a path | AC-055, AC-081, NFR-10 |
| Secrets inside diffs | Case Editor, finding conversion | DB, LLM provider, log | stored and sent like a PR diff today; never logged | NFR-11 |

## UX proposals
- **UX-01** [accepted] Drop banner built from deltas, without a model call — makes a regression visible at once; low cost. → AC-127
- **UX-02** [accepted] Period filter 7 / 30 / 90 days — low cost. → AC-094, AC-095
- **UX-03** [accepted] System prompt diff with a list of model and skill changes — explains the cause; medium cost. → AC-107, AC-108
- **UX-04** [accepted] Regressed and fixed cases in the comparison — explains which cases moved the metrics; low cost. → AC-110
- **UX-05** [later] "Promote vN" in the comparison — needs a restore route for agent versions and a rule for skills changed or deleted since. Until then the button is not shown.
- **UX-06** [later] "Files" tab in the Case Editor — useful only if eval input ever includes file context. Until then the tab is not shown.

## Open questions
None.
- ~~**Q-01** Limits in NFR-01~~ — answered in IN-27.
- ~~**Q-02** Eval data of a deleted agent~~ — answered in IN-28 (AC-061, AC-062).
