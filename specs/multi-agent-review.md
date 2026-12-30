<!-- spec-creator -->
# Spec: Multi-Agent Review
Spec ID: SPEC-05
Status: approved
Supersedes: `server/specs/review-flow.md` RF-2 (target resolution, extended), RF-10 (sequential execution, replaced), RF-43 (`learn` not routed, replaced)
Modules: server, client, e2e

## Problem and user
A developer reviewing a PR with several DevDigest agents can today run one agent or all enabled agents, never a chosen subset. The agents run one after another, so the wait grows with every agent. Results land as separate runs in one timeline: nothing says which runs belong together, and the developer compares findings by eye to see where agents repeat or contradict each other. Time and cost are known only after the run.

## Goals / Non-goals
### Goals
- **G-01** Run any chosen subset of agents on a PR in one action, with a time and cost estimate shown before the run.
- **G-02** Agents of one run execute in parallel (at most 4 at a time), and a failure of one leaves the others' results intact.
- **G-03** Findings at the same code location are read as one group, with every original finding and its author available.
- **G-04** Every location where agents disagree is visible on one screen.
- **G-05** Tokens, cost and grounding decisions of each agent's run can be explained from its trace.
- **G-06** Measured "1 agent vs 3 agents" time, tokens and cost are recorded in the repo, whatever the ratio turns out to be.

### Non-goals
- `Reply to author` (shown in IN-06): not in the request, and the action has no server implementation.
- A generated reason under "did not flag" (shown in IN-05, IN-06): agents report only what they find, so a reason would be invented.
- Memory page, embeddings, or use of learned entries in review prompts: `Learn` only stores the entry.
- A history list of multi-agent runs: each run has a permanent URL, and the latest one per PR is linked.
- Text-similarity or LLM-based grouping. Two different problems on the same lines share a group (accepted trade-off, IN-08).
- Other new sidebar items of the designs (Memory, Agent Performance, CI Runs).
- `agent-runner/` and any `ci/` code: owned by the parallel Export-to-CI work.
- Recording tokens of a run that fails after its LLM call (existing gap, `server/specs/review-flow.md` RF-29).

## User stories
- **US-01** As a developer on a PR page, I want to tick the agents to run, so that I start exactly the review I need. (Goals: G-01)
- **US-02** As a developer, I want a Configure run screen with PR, agents and estimates, so that I know the expected time and cost before I pay. (Goals: G-01)
- **US-03** As a developer, I want the chosen agents to run in parallel as one run, so that I wait less and keep results when one agent fails. (Goals: G-02)
- **US-04** As a developer, I want each agent's live status and results side by side, so that I can compare them. (Goals: G-02, G-05)
- **US-05** As a developer, I want a detailed view per agent with finding actions, so that I can triage without leaving the page. (Goals: G-03)
- **US-06** As a developer, I want to see where agents disagree, so that I look first at contested places. (Goals: G-03, G-04)
- **US-07** As the DevDigest owner, I want measured numbers for 1 vs 3 agents, so that claims about parallel cost rest on data. (Goals: G-06)

## Acceptance criteria (EARS)

### US-01 — picker on the PR page
- **AC-001** [event] When the user opens Run Review on the PR page, the picker shall list every agent of the workspace with a checkbox, its name and its estimated duration. (Sources: IN-01, IN-02)
- **AC-002** [event] When the picker opens, the picker shall have exactly the enabled agents ticked. (Sources: IN-02, IN-15)
- **AC-003** [ubiquitous] The picker shall mark every disabled agent with a "disabled" label. (Sources: IN-15)
- **AC-004** [ubiquitous] The picker shall show the number of ticked agents as N in the "Run multi-agent review (N)" button. (Sources: IN-01, IN-02)
- **AC-005** [state] While no agent is ticked, the picker shall keep the run button disabled. (Sources: D-01)
- **AC-006** [event] When the user activates Clear, the picker shall untick every agent. (Sources: IN-02)
- **AC-007** [event] When the API accepts a run started from the picker, the client shall open the results page of that run. (Sources: IN-11)
- **AC-008** [unwanted] If the API rejects a run, then the picker shall keep the user's selection. (Sources: D-02)
- **AC-009** [state] While the PR is merged or closed, the picker shall show the existing merged-PR warning. (Sources: IN-17)
- **AC-010** [event] When the user activates "Configure agents…", the client shall open the Agents page. (Sources: IN-02, IN-17)
- **AC-011** [state] While the workspace has no agents, the picker shall show a link to create an agent instead of the run button. (Sources: D-03)

### US-02 — Configure run
- **AC-012** [ubiquitous] The sidebar shall list "Multi-Agent Review" in a GLOBAL group, leading to the Configure run screen of the active repo. (Sources: IN-03)
- **AC-013** [state] While no PR is selected, the Configure run screen shall show the "Pick a pull request first" placeholder in place of the agent list. (Sources: IN-03)
- **AC-014** [state] While no PR is selected, the Configure run screen shall keep the run button disabled. (Sources: IN-03, D-04)
- **AC-015** [event] When a PR is selected, the Configure run screen shall list every agent with a checkbox, name, description, estimated duration and estimated cost. (Sources: IN-01, IN-04, D-05)
- **AC-016** [event] When a PR is selected, the Configure run screen shall have exactly the enabled agents ticked. (Sources: IN-15)
- **AC-017** [event] When the user activates "Select all", the Configure run screen shall tick every enabled agent. (Sources: IN-04, IN-15)
- **AC-018** [ubiquitous] The API shall compute an agent's estimate as the mean duration and mean cost of its latest 10 successful review runs on the agent's current model. (Sources: IN-01, D-06)
- **AC-019** [unwanted] If an agent has no such run, then the client shall show "—" for its estimate. (Sources: D-06)
- **AC-020** [ubiquitous] The Configure run screen shall show the total estimated cost as the sum of the ticked agents' known cost estimates. (Sources: IN-04)
- **AC-021** [ubiquitous] The Configure run screen shall show the total estimated duration as the larger of the longest ticked estimate and the sum of ticked estimates divided by 4. (Sources: IN-04, IN-13)
- **AC-022** [state] While at least one ticked agent has no estimate, the Configure run screen shall label the totals as partial. (Sources: D-06)
- **AC-023** [event] When a selected PR already has a multi-agent run, the Configure run screen shall show a link to the latest one. (Sources: IN-16)
- **AC-024** [event] When the user activates "Configure run" on the results page, the client shall open the Configure run screen with that run's PR selected. (Sources: IN-05)
- **AC-025** [unwanted] If the PR list or the agent list fails to load, then the Configure run screen shall show an error with a retry control. (Sources: D-02)

### US-03 — parallel execution and grouping of runs
- **AC-026** [event] When `POST /pulls/:id/review` receives a set of agent ids, the API shall create one multi-agent run that owns one agent run per distinct agent id. (Sources: IN-01, IN-18)
- **AC-027** [ubiquitous] The API shall return the multi-agent run id together with the agent run ids before any agent finishes. (Sources: IN-01, IN-18)
- **AC-028** [unwanted] If any requested agent id is unknown in the workspace, then the API shall answer 404 without creating any run. (Sources: D-07)
- **AC-029** [unwanted] If the set of agent ids is empty or holds more than 20 ids, then the API shall answer with a 4xx validation error without creating any run. (Sources: D-07)
- **AC-030** [ubiquitous] The API shall keep the behaviour of the existing single-agent and all-enabled request forms, without creating a multi-agent run for them. (Sources: IN-18)
- **AC-031** [ubiquitous] The review run shall execute at most 4 agents of one request at the same time. (Sources: IN-07, IN-13)
- **AC-032** [event] When an agent run finishes while others are queued, the review run shall start the next queued agent. (Sources: IN-13)
- **AC-033** [ubiquitous] The review run shall load the diff and resolve the PR intent once per request, whatever the number of agents. (Sources: IN-01, IN-18)
- **AC-034** [unwanted] If one agent fails, then the review run shall complete every other agent and store its findings. (Sources: IN-01)
- **AC-035** [unwanted] If the shared diff load fails, then the API shall mark every agent run of the request as failed with the load error. (Sources: IN-18)
- **AC-036** [event] When the user cancels a queued agent run, the review run shall not send an LLM request for it. (Sources: D-08)
- **AC-037** [event] When the API starts, the API shall mark every agent run left queued or running by an earlier process as failed. (Sources: IN-18)

### US-04 — results page, Columns
- **AC-038** [ubiquitous] The results page shall have a permanent URL per multi-agent run. (Sources: IN-16)
- **AC-039** [ubiquitous] The Columns view shall show one column per agent run with the agent's name, status, duration, cost, score, findings and finding count. (Sources: IN-05)
- **AC-040** [ubiquitous] Each column shall show one status out of queued, running, done, failed and cancelled as text. (Sources: IN-01, IN-13)
- **AC-041** [state] While any agent run is queued or running, the results page shall show a changed status or a new result within 3 s of its being stored, without a page reload. (Sources: IN-01)
- **AC-042** [unwanted] If an agent run failed, then its column shall show the failure reason. (Sources: IN-01, D-09)
- **AC-043** [event] When the user activates View trace in a column, the results page shall open the run trace drawer of that agent run. (Sources: IN-01, IN-05)
- **AC-044** [state] While an agent run is queued or running, its trace drawer shall stream the live log. (Sources: IN-01)
- **AC-045** [ubiquitous] The trace of a completed agent run shall show tokens in, tokens out, cost, the grounding summary and, for each finding dropped by the grounding gate, the drop reason. (Sources: IN-01)
- **AC-046** [ubiquitous] The results page header shall show the PR, the number of agents, the wall-clock duration of the run and the sum of known agent costs. (Sources: IN-05, D-10)
- **AC-047** [unwanted] If the multi-agent run does not exist in the workspace, then the results page shall show a not-found state with a link to Configure run. (Sources: D-02)
- **AC-048** [state] While an agent finished with no findings, its column shall show "No findings.". (Sources: D-09)

### US-05 — results page, Tabs + detail
- **AC-049** [event] When the user switches between Columns and Tabs, the client shall store the chosen view in the URL. (Sources: IN-05, IN-06, D-11)
- **AC-050** [ubiquitous] The Tabs view shall show one tab per agent run with the agent's name and score or, without a score, its status. (Sources: IN-06)
- **AC-051** [ubiquitous] The selected tab shall show the agent's review summary, score, duration, cost and View trace. (Sources: IN-06)
- **AC-052** [ubiquitous] Each finding in the selected tab shall show severity, category, title, file and lines, and confidence. (Sources: IN-01, IN-06)
- **AC-053** [event] When the user expands a finding, the Tabs view shall show its original rationale and, where present, its suggested fix. (Sources: IN-01, IN-06)
- **AC-054** [ubiquitous] An expanded finding shall offer Accept, Dismiss, Learn and Turn into eval case. (Sources: IN-01, IN-12)
- **AC-055** [event] When the user accepts or dismisses a finding, the results page shall show the stored decision. (Sources: IN-01, IN-18)
- **AC-056** [event] When the user activates Learn, the API shall store one memory entry of kind "learning", scoped to the repo, with the finding's text and a reference to the finding. (Sources: IN-09)
- **AC-057** [event] When the user activates Learn on a finding that already has a memory entry, the API shall return the existing entry without creating another. (Sources: IN-09, D-12)
- **AC-058** [state] While a finding has a memory entry, its Learn control shall read "Learned". (Sources: IN-09)
- **AC-059** [event] When the user activates a finding in the Columns view, the results page shall open that finding expanded in the Tabs view. (Sources: D-11)
- **AC-060** [unwanted] If a finding action fails, then the results page shall keep the finding's previous state. (Sources: D-02)

### US-06 — grouping and Where agents disagree
- **AC-061** [ubiquitous] The API shall place two findings of one multi-agent run in the same group when they name the same file and their line ranges share at least one line, directly or through other findings of the group. (Sources: IN-08)
- **AC-062** [ubiquitous] Each group shall carry every original finding with its agent, severity, title and rationale unchanged. (Sources: IN-01, IN-08)
- **AC-063** [ubiquitous] Each group shall show one verdict per agent of the run. (Sources: IN-01, IN-05)
- **AC-064** [ubiquitous] For an agent with several findings in one group, the verdict shall be the highest severity among them. (Sources: D-13)
- **AC-065** [state] While an agent is done and has no finding in the group, its verdict shall read "did not flag" without a reason. (Sources: IN-10)
- **AC-066** [state] While an agent is queued, running, failed or cancelled, its verdict shall read "no result" instead of "did not flag". (Sources: D-14)
- **AC-067** [ubiquitous] The API shall mark a group as a conflict when, among the agents that are done, at least one did not flag it or two flagged it with different severities. (Sources: IN-14)
- **AC-068** [state] While "Show only conflicts" is off, the disagreement block shall list every group. (Sources: IN-14)
- **AC-069** [state] While "Show only conflicts" is on, the disagreement block shall list only groups marked as a conflict. (Sources: IN-14)
- **AC-070** [ubiquitous] The disagreement block shall be present in both the Columns view and the Tabs view. (Sources: IN-05, IN-06)
- **AC-071** [state] While fewer than two agents are done, the disagreement block shall state that at least two completed agents are needed for a comparison. (Sources: D-15)

### US-07 — measurement
- **AC-072** [ubiquitous] The repo shall hold a measurement record with, for a 1-agent run and a 3-agent run on the same PR head commit, the wall-clock duration, per-agent duration, tokens in, tokens out and cost. (Sources: IN-01, IN-19)
- **AC-073** [ubiquitous] The measurement record shall state the models, the number of repetitions, whether the PR intent was already cached, and the cost of any shared intent call. (Sources: IN-01, IN-19)
- **AC-074** [ubiquitous] The measurement record shall report the measured ratios without a target ratio. (Sources: IN-01)

## Edge cases
- **EC-01** Exactly one agent ticked → a multi-agent run with one column; the comparison message applies: AC-026, AC-071.
- **EC-02** The same agent id sent twice → one agent run: AC-026.
- **EC-03** More than 4 agents → the rest are queued: AC-031, AC-032, AC-040.
- **EC-04** All agents fail → every column shows its reason and the block has no comparison: AC-042, AC-071.
- **EC-05** An agent is deleted after the run → its column stays, named from the stored run data: AC-039, contract MC-03.
- **EC-06** An agent run is deleted from the PR's history → its column and findings disappear from the multi-agent run: AC-039.
- **EC-07** Finding A (lines 1–5), B (4–9), C (8–12) → one group through B, though A and C share no line: AC-061.
- **EC-08** A finding with swapped start and end lines → treated as the same range: AC-061.
- **EC-09** An unpriced model → cost "—" for that agent, left out of the sum: AC-046.
- **EC-10** API restart in mid-run → agent runs become failed and their live log is gone; the page stops updating: AC-037, AC-042.
- **EC-11** The page is opened in two tabs or reloaded in mid-run → state comes from the API: AC-038, AC-041.
- **EC-12** A second multi-agent run on the same PR while the first is running → both proceed independently; each has its own limit of 4: AC-026, AC-031.
- **EC-13** Long agent names, titles and paths → truncated in columns, with the full value available on hover: NFR-05.

## Non-functional requirements
- **NFR-01** [limits] The results page shall keep at most one live event stream open at a time. Browsers allow about 6 HTTP/1.1 connections per host, so one stream per agent would block other requests. (Sources: IN-18, D-16)
- **NFR-02** [performance] Reading a multi-agent run and its groups shall make no LLM call and no GitHub call. (Sources: IN-08)
- **NFR-03** [accessibility] Status, severity and conflict verdicts shall be readable as text, not by colour alone. (Sources: IN-05)
- **NFR-04** [accessibility] Picker checkboxes, tabs, the conflict toggle and the trace drawer shall be operable by keyboard; Escape closes the picker and the drawer. (Sources: D-11)
- **NFR-05** [i18n] Every new UI string shall come from the English messages catalogue. The header shall say "parallel", not "fan-out via worktrees", which does not describe how agents run. (Sources: D-10)
- **NFR-06** [limits] The existing limit of 10 review requests per minute shall stay. (Sources: IN-18)
- **NFR-07** [security] Every read and write shall be scoped to the caller's workspace; an id from another workspace answers 404. (Sources: IN-18)
- **NFR-08** [reliability] Existing runs without a multi-agent parent shall stay readable after the schema change. (Sources: IN-18)

## Module contracts
| ID | Producer → consumer | Channel (route, shared contract, MCP tool, DB table) | Data (fields, shape) | New / changed / existing | ACs |
|----|----------------------|--------------------------------------------------------|----------------------|--------------------------|-----|
| MC-01 | client → server | `POST /pulls/:id/review`, `RunRequest` | adds `agentIds?: string[]` beside `agentId?`, `all?` | changed | AC-026, AC-028…AC-030 |
| MC-02 | server → client | same route, `ReviewRunResponse` | adds `multi_agent_run_id: string \| null` | changed | AC-027 |
| MC-03 | server → client | `GET /multi-agent-runs/:id`, `MultiAgentRun` | existing contract plus: column `status` gains `queued`, `cancelled`; column `error`; nullable `agent_id`; full finding records (confidence, rationale, suggestion, decisions, eval case and memory ids); wall-clock `total_duration_ms` | new route, changed contract | AC-038…AC-055 |
| MC-04 | server → client | part of `MultiAgentRun.conflicts`, `Conflict` | all groups: `file`, `start_line`, `end_line`, `title` (from the highest-severity finding), `is_conflict`, takes with `verdict` ∈ severity, `ignored`, `no_result`, and the ids of the original findings | changed | AC-061…AC-071 |
| MC-05 | server → client | `GET /pulls/:id/multi-agent` | id and time of the PR's latest multi-agent run, or `null` | new | AC-023 |
| MC-06 | server → client | `GET /agents/run-estimates` | per agent: `agent_id`, `avg_duration_ms \| null`, `avg_cost_usd \| null`, `sample_size` | new | AC-001, AC-015, AC-018…AC-022 |
| MC-07 | client → server | `POST /findings/:id/learn` | returns the finding with `memory_id` | new route for the existing `learn` action kind | AC-056…AC-058 |
| MC-08 | server ↔ DB | `multi_agent_runs`, `agent_runs`, `memory` | nullable parent reference from agent run to multi-agent run; data for the queued state and the wall-clock end; one memory entry per finding | changed schema, new migration | AC-026, AC-037, AC-046, AC-057, NFR-08 |
| MC-09 | server → client | `GET /runs/:id/trace`, `GET /runs/:id/events` | unchanged | existing | AC-043…AC-045 |

`RunRequest`, `ReviewRunResponse`, `MultiAgentRun`, `Conflict` and the finding record live in `server/src/vendor/shared` and are mirrored by hand into `client/src/vendor/shared`. `reviewer-core` consumes the shared source but none of these shapes, so its behaviour does not change. `mcp/` keeps using the unchanged request forms (AC-030).

## Inputs and provenance
| ID | Kind | Reference | What it contributed |
|----|------|-----------|---------------------|
| IN-01 | user request | requirements and expected result, 2026-12-24 | scope, worktree boundaries, measurement rule |
| IN-02 | design PNG | `specs/multi-agent-review/01-pr-page-picker.png` | picker |
| IN-03 | design PNG | `specs/multi-agent-review/02-configure-empty.png` | Configure run, no PR; sidebar item |
| IN-04 | design PNG | `specs/multi-agent-review/03-configure-selected.png` | Configure run, agents and estimates |
| IN-05 | design PNG | `specs/multi-agent-review/04-results-columns.png` | Columns, disagreement block |
| IN-06 | design PNG | `specs/multi-agent-review/05-results-tabs.png` | Tabs + detail |
| IN-07 | user answer | round 1, parallelism | change sequential execution to parallel with a limit |
| IN-08 | user answer | round 1, grouping | same file + overlapping lines, the rule of `server/src/modules/evals/scorer.ts` `matches` |
| IN-09 | user answer | round 1, Learn | minimal write to `memory` |
| IN-10 | user answer | round 2, did not flag | no reason shown |
| IN-11 | user answer | round 2, after start | open the results page |
| IN-12 | user answer | round 2, Reply | not built now |
| IN-13 | user answer | round 3, limit | 4 agents at a time, others queued |
| IN-14 | user answer | round 3, conflicts | toggle off = all groups, on = conflicts only |
| IN-15 | user answer | round 3, disabled agents | listed, labelled, not ticked, selectable |
| IN-16 | user answer | round 3, history | permanent URL and link to the latest run |
| IN-17 | code | `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.tsx` | current dropdown: all agents listed, merged warning, Configure agents link |
| IN-18 | existing spec, code | `server/specs/review-flow.md`; `server/src/modules/reviews/run-executor.ts` (`for (const { agent, runId } of jobs)`); `server/src/db/schema/runs.ts`; `server/src/vendor/shared/contracts/observability.ts` | run creation, sequential loop, unlinked `multi_agent_runs`, starter contracts |
| IN-19 | user answer | round 2, measurement | Claude runs it after the code, asking for permission with a cost estimate first |

Design findings from the analysis:
| ID | Kind | Design | Finding | Resolved in |
|----|------|--------|---------|-------------|
| D-01 | gap | IN-02 | Nothing ticked is not shown | AC-005 |
| D-02 | gap | all | Error states are not shown | AC-008, AC-025, AC-047, AC-060 |
| D-03 | gap | IN-02 | No agents exist | AC-011 |
| D-04 | corner case | IN-03 | The button is active with "(4)" although no PR is chosen | AC-014 |
| D-05 | contract | IN-04 | Card text reads like a past review's summary; the agent's own description is used | AC-015 |
| D-06 | corner case | IN-04 | Agent without past runs, or with a changed model | AC-018, AC-019, AC-022 |
| D-07 | corner case | IN-04 | Invalid agent sets | AC-028, AC-029 |
| D-08 | corner case | IN-05 | Cancelling an agent that has not started | AC-036 |
| D-09 | gap | IN-05 | Only finished columns are drawn | AC-040, AC-042, AC-048 |
| D-10 | contract | IN-05 | "8.2s total" equals the slowest agent and leaves out shared preparation; "fan-out via worktrees" is not true | AC-046, NFR-05 |
| D-11 | UX | IN-05, IN-06 | View not linkable; no path from a column finding to its detail | AC-049, AC-059, NFR-04 |
| D-12 | corner case | IN-06 | Repeated Learn | AC-057 |
| D-13 | corner case | IN-05 | One agent with two findings on the same lines | AC-064 |
| D-14 | corner case | IN-05 | A failed agent must not look as if it saw no problem | AC-066 |
| D-15 | corner case | IN-05 | Comparison with fewer than two results | AC-071 |
| D-16 | contract | IN-05 | One live stream per column exceeds the browser's connection limit | NFR-01, AC-041 |
| D-17 | gap | IN-05 | The block shows Architecture, which is not among the 4 selected agents, and omits some that are | AC-063 |

## Untrusted inputs
| Input | Enters at | Sink | Required handling | ACs |
|-------|-----------|------|-------------------|-----|
| LLM finding text (title, rationale, suggestion), review summary | agent run | rendered DOM | rendered with the existing sanitised Markdown component; titles as plain text | AC-052, AC-053 |
| LLM finding text | Learn | `memory` table | stored as data with its source; not inserted into any prompt by this feature | AC-056 |
| PR title and file paths from GitHub | PR list, findings | rendered DOM, links | rendered as text; links built with the existing URL helpers | AC-015, AC-039 |
| Provider error text | failed run | rendered DOM | rendered as plain text | AC-042 |
| Agent ids in the request | `POST /pulls/:id/review` | SQL | validated and looked up within the workspace | AC-028, AC-029, NFR-07 |

## UX proposals
- **UX-01** [accepted] The chosen view is kept in the URL, so a link opens the same view — low cost → AC-049.
- **UX-02** [accepted] A click on a finding in a column opens its detail in Tabs — saves a manual search, low cost → AC-059.
- **UX-03** [later] A list of past multi-agent runs per PR — handy for comparing prompts, adds UI beyond the designs.

## Open questions
None. All questions were answered in rounds 1–3; the user confirmed the proposed defaults (AC-018, AC-021, AC-029, AC-041, UX-01, UX-02) by approving the spec on 2026-12-24.
