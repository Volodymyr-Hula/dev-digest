<!-- spec-creator -->
# Spec: Export to CI (wizard, agent CI tab, CI Runs, verified ingest)
Spec ID: SPEC-06
Status: approved
Supersedes: None (gives the unused template tables `ci_installations` / `ci_runs` in `server/src/db/schema/ci.ts` and the unused CI contracts in `server/src/vendor/shared/contracts/eval-ci.ts` their first behaviour; no spec covered them)
Modules: server, client, agent-runner (shared contract in `server/src/vendor/shared` + mirror in `client/src/vendor/shared`; `reviewer-core` and `mcp/` unaffected)

## Problem and user
The owner of a DevDigest reviewer agent can run it only by hand, from the studio, on their own machine. Pull requests nobody opens in the studio are never reviewed, and a critical finding cannot stop a merge. The `agent-runner` package can already run the same review inside GitHub Actions, but nothing generates its configuration, delivers it to a repository or brings the results back.

## Terms
- **Target repository**: the GitHub repository that receives the exported files.
- **Installation**: the record that one agent was exported to one target repository. **Pending**: exported, but the agent's manifest is not on the default branch yet. **Active**: the manifest is on the default branch.
- **Setup PR**: the pull request from branch `devdigest/ci` that carries the exported files.
- **Bundle**: all files of one export: the agent manifest, its skills, `.devdigest/memory.jsonl`, the runner and the workflow.
- **Runner**: the bundled `agent-runner`, exported as `.devdigest/runner/index.js`.
- **Agent slug**: the file-safe name of an agent, unique inside one target repository.
- **Result**: the `devdigest-result.json` file the runner writes, uploaded by the workflow as a GitHub Actions artifact.
- **Gate**: the rule "Fail CI on" (`never`, `critical`, `warning`, `any`), stored in the manifest.
- **Verdict**: `request_changes` when the gate is triggered, `approve` when there are no findings, `comment` otherwise. It never comes from the model.
- **Sync**: the API reading workflow runs and results from GitHub for all installations.

## Goals / Non-goals
### Goals
- **G-01** An agent reaches a target repository through a reviewable PR or a zip, never by a direct write to the default branch.
- **G-02** Code changed by a pull request is not executed with the model key by the exported workflow.
- **G-03** With a required check, a finding at or above the gate blocks the merge.
- **G-04** Every completed CI review is visible in DevDigest with repository, PR, commit, agent, verdict, findings, cost, duration and job link.
- **G-05** A CI result is stored only after its origin is verified against GitHub's own data.
- **G-06** The user can see when the agent in CI differs from the agent in the studio.

### Non-goals
- CircleCI, Jenkins and Generic CLI: no working generator exists, so they are not shown (IN-14).
- A published `devdigest/review-action@v1`. The design's `uses:` line is a placeholder; the workflow runs the bundled runner.
- Receiving results by an inbound request. The API stays on loopback without authentication (IN-07).
- Reviewing PRs that come from forks of the target repository.
- Reading, checking or writing Actions secrets, and configuring rulesets or branch protection.
- The multi-agent run service and the PR feed (owned by another worktree). PR screens keep their current numbers (IN-09).
- Repo-intel context, PR intent and project-context documents in CI. The runner does not have them, so CI and studio findings may differ.
- Uninstalling an agent from a repository, automatic update PRs, finding details in CI Runs, MCP exposure.
- The Stats tab and the sidebar items shown in the designs but not built.

## User stories
- **US-01** As an agent owner, I want a four-step wizard, so that I can see and adjust everything before it reaches a repository. (Goals: G-01)
- **US-02** As an agent owner, I want the export delivered as a PR or a zip, so that the change is reviewed like any other. (Goals: G-01)
- **US-03** As a repository maintainer, I want the workflow to be safe with secrets, so that a PR cannot steal the key or weaken the review. (Goals: G-02)
- **US-04** As a repository maintainer, I want each PR reviewed and optionally blocked, so that critical problems are not merged. (Goals: G-03)
- **US-05** As an agent owner, I want CI results in DevDigest with a verified origin, so that I can trust the history. (Goals: G-04, G-05)
- **US-06** As an agent owner, I want a CI Runs page, so that I can follow all CI reviews in one place. (Goals: G-04)
- **US-07** As an agent owner, I want a CI tab on the agent, so that I see where it is installed, how it does and whether it is outdated. (Goals: G-04, G-06)

## Acceptance criteria (EARS)

### US-01 Wizard
- **AC-001** [event] When the user activates "Add to CI" or "Add repository" on the CI tab, the CI tab shall open the wizard at step Target with the steps in the order Target, Preview, Configure, Install. (Sources: IN-01, IN-03, IN-04)
- **AC-002** [ubiquitous] The Target step shall offer GitHub Actions as the only target. (Sources: IN-01, IN-14, D-01)
- **AC-003** [ubiquitous] The Target step shall offer the workspace's imported repositories as target repositories, with the currently selected one preselected. (Sources: D-02)
- **AC-004** [state] While no target repository is selected, the wizard shall keep Continue disabled. (Sources: D-02)
- **AC-005** [unwanted] If the agent's provider is not OpenRouter, then the Target step shall replace Continue with an explanation and a link to the agent's Config tab. (Sources: IN-13)
- **AC-006** [unwanted] If an export or preview request names an agent whose provider is not OpenRouter, then the API shall answer 409 without contacting GitHub. (Sources: IN-13)
- **AC-007** [event] When the Preview step opens, the wizard shall list every file of the bundle by path. (Sources: IN-01, IN-05)
- **AC-008** [ubiquitous] The Preview step shall allow editing of `.github/workflows/devdigest-review.yml` only. (Sources: IN-01, IN-05, D-03)
- **AC-009** [ubiquitous] The Preview step shall show the runner by path and size instead of its contents. (Sources: D-04)
- **AC-010** [event] When the user selects `.devdigest/memory.jsonl`, the Preview step shall state that CI reviews do not use this file yet. (Sources: IN-15)
- **AC-011** [ubiquitous] The Configure step shall offer the `pull_request` events `opened` and `synchronize`, both selected, and `reopened`, not selected, when the agent has no installation in the target repository. (Sources: IN-01, D-05)
- **AC-012** [state] While no event is selected, the Configure step shall keep Continue disabled. (Sources: D-05)
- **AC-013** [ubiquitous] The Configure step shall offer exactly one of "GitHub review" (default), "PR comment" and "None (exit code only)" as the way to publish the result. (Sources: IN-01, D-05)
- **AC-014** [ubiquitous] The Configure step shall state that blocking a merge requires the agent's check to be required in the repository's ruleset or branch protection. (Sources: IN-02)
- **AC-015** [complex] While the workflow has no manual edits, when the user changes a Configure option, the wizard shall regenerate the workflow with that option. (Sources: IN-12, D-06)
- **AC-016** [complex] While the workflow has manual edits, when the user changes a Configure option, the wizard shall ask whether to regenerate the file or to keep the edits without the new option. (Sources: IN-12, D-06)
- **AC-017** [unwanted] If the edited workflow is not valid YAML, then the wizard shall show the parse error and keep Continue disabled. (Sources: D-03)
- **AC-018** [unwanted] If generating the preview fails, then the Preview step shall show the reason with a Retry action. (Sources: D-07)
- **AC-019** [unwanted] If the runner bundle is not built on the DevDigest machine, then the API shall answer the preview or export request with an error that names the build command. (Sources: IN-16, D-04)
- **AC-020** [event] When the user closes the wizard after editing the workflow and before installing, the wizard shall ask for confirmation. (Sources: D-08)

### US-02 Delivery
- **AC-021** [event] When the user installs with "Open a PR with these files", the API shall commit the bundle to branch `devdigest/ci` of the target repository as one commit. (Sources: IN-01, IN-06)
- **AC-022** [event] When the commit succeeds and no open PR from `devdigest/ci` exists, the API shall open a PR titled "Add DevDigest CI review" into the repository's default branch. (Sources: IN-01, IN-06)
- **AC-023** [complex] While an open PR from `devdigest/ci` exists, when the user installs, the API shall add the commit to that PR. (Sources: D-09)
- **AC-024** [complex] While branch `devdigest/ci` exists without an open PR, when the user installs, the API shall build the commit on the current head of the default branch. (Sources: D-09)
- **AC-025** [ubiquitous] The API shall not commit exported files to any branch other than `devdigest/ci`. (Sources: IN-01)
- **AC-026** [ubiquitous] The exported workflow shall contain one job for the exported agent and one for every other agent installed in the same target repository. (Sources: IN-08)
- **AC-027** [unwanted] If two agents of one target repository would get the same slug, then the API shall give the later one a distinct slug. (Sources: IN-08, D-10)
- **AC-028** [event] When the PR is opened or updated, the Install step shall show a link to it. (Sources: D-11)
- **AC-029** [event] When the install succeeds, the Install step shall name `OPENROUTER_API_KEY` as the Actions secret to add under Settings → Secrets and variables → Actions. (Sources: IN-02)
- **AC-030** [ubiquitous] The wizard shall not request the value of any secret. (Sources: IN-02)
- **AC-031** [event] When the user installs with "Copy files as a zip", the browser shall download a zip holding the same paths and contents as the PR would. (Sources: IN-01, IN-06)
- **AC-032** [event] When an export succeeds, the API shall store one pending installation per agent and target repository, replacing the earlier export's settings. (Sources: IN-01, D-12)
- **AC-033** [unwanted] If GitHub rejects the commit or the PR, then the API shall answer with an error that states GitHub's reason without storing an installation. (Sources: D-11)
- **AC-034** [unwanted] If no GitHub token is configured, then the Install step shall disable the PR option with a link to Settings. (Sources: D-11)
- **AC-035** [state] While an install is in progress, the wizard shall keep Install disabled. (Sources: D-11)
- **AC-036** [unwanted] If the workflow on the default branch differs from the one DevDigest last exported, then the Preview step shall warn that the export replaces it. (Sources: IN-08, D-13)
- **AC-037** [ubiquitous] The Install step shall link to setup instructions that cover enabling Actions in a fork, adding the secret, making the check required and the limits of NFR-07. (Sources: IN-02, IN-06, D-23)

### US-03 Workflow safety
- **AC-040** [ubiquitous] The exported workflow shall check out the base commit of the pull request. (Sources: IN-11)
- **AC-041** [ubiquitous] The exported workflow shall run `.devdigest/runner/index.js` and no third-party review action. (Sources: IN-01)
- **AC-042** [ubiquitous] The exported workflow shall use the `pull_request` trigger. (Sources: IN-01, IN-19)
- **AC-043** [ubiquitous] The exported workflow shall grant the token no permission beyond reading contents and reading or writing pull requests. (Sources: IN-02)
- **AC-044** [optional] Where "None (exit code only)" is selected, the exported workflow shall grant the token read permissions only. (Sources: IN-02)
- **AC-045** [unwanted] If the PR's head repository name differs from the target repository name, then the exported workflow shall skip the review job. (Sources: IN-11, IN-19, D-14)
- **AC-046** [unwanted] If the agent's manifest is absent from the base commit, then the review job shall succeed with a notice that the review starts after the setup PR is merged. (Sources: IN-11, D-15)
- **AC-047** [unwanted] If `OPENROUTER_API_KEY` is empty, then the runner shall fail with a message that names this secret. (Sources: IN-02, D-15)
- **AC-048** [ubiquitous] The exported workflow shall expose the model key to the runner step only. (Sources: IN-02)

### US-04 Review in CI
- **AC-050** [event] When a review job starts, the runner shall review the PR diff with the one manifest whose slug the job names. (Sources: IN-08, IN-17)
- **AC-051** [ubiquitous] The exported manifest and skill files shall carry the same prompt, model, strategy, gate and enabled-skill text, including the untrusted-content wrapping, that a studio review uses. (Sources: IN-18)
- **AC-052** [event] When a review finishes, the runner shall publish only findings that passed the grounding gate. (Sources: IN-02, IN-17)
- **AC-053** [event] When a review finishes, the runner shall publish it in the way selected in the Configure step. (Sources: IN-01, IN-17)
- **AC-054** [event] When a finding is at or above the gate, the review job shall end as failed. (Sources: IN-02)
- **AC-055** [event] When no finding is at or above the gate, the review job shall end as succeeded. (Sources: IN-02)
- **AC-056** [ubiquitous] The review job of an agent shall keep the same check name across exports. (Sources: IN-02)
- **AC-057** [event] When the runner has written a result, the workflow shall upload it as an artifact even if the gate failed the job. (Sources: IN-02, IN-07)
- **AC-058** [unwanted] If the review cannot be completed, then the runner shall fail the job without publishing a review. (Sources: IN-17)

### US-05 Ingest
- **AC-060** [event] When a sync finds a completed review job of an installed agent, the API shall read its result from GitHub with the configured GitHub token. (Sources: IN-07)
- **AC-061** [event] When a result passes verification, the API shall store one `agent_runs` row with `source = 'ci'` linked to one `ci_runs` row. (Sources: IN-01)
- **AC-062** [unwanted] If the workflow run was not produced by `.github/workflows/devdigest-review.yml` on a `pull_request` event in the installation's repository, then the API shall ignore it. (Sources: IN-02, IN-07)
- **AC-063** [unwanted] If the repository, PR number, commit SHA, workflow run or agent slug in the result differs from GitHub's data for that run, then the API shall record the run as failed with the reason "unverified result". (Sources: IN-02, IN-07)
- **AC-064** [unwanted] If a result does not match contract C-04 or exceeds NFR-03, then the API shall record the run as failed with the reason "invalid result". (Sources: IN-07, D-16)
- **AC-065** [event] When a sync meets an already stored combination of repository, workflow run, attempt and agent, the API shall leave the stored run unchanged. (Sources: D-17)
- **AC-066** [unwanted] If a review job failed or was cancelled without a result, then the API shall record the run as failed with the job's conclusion as the reason. (Sources: D-16)
- **AC-067** [state] While a review job is queued or in progress, the API shall return it with status `running` without an `agent_runs` row. (Sources: IN-20, D-17)
- **AC-068** [unwanted] If the PR is not imported in DevDigest, then the API shall store the run with its PR number and no PR link. (Sources: D-18)
- **AC-069** [ubiquitous] The PR run history, active-run list and PR cost total shall exclude runs with `source = 'ci'`. (Sources: IN-09)
- **AC-070** [event] When a sync finds the agent's manifest on the default branch, the API shall mark the installation active. (Sources: D-12)
- **AC-071** [unwanted] If GitHub cannot be read for one repository, then the sync shall continue with the others. (Sources: D-19)
- **AC-072** [complex] While a sync is running, when another sync is requested, the API shall return the running sync's outcome. (Sources: IN-10, D-17)

### US-06 CI Runs page
- **AC-080** [ubiquitous] The sidebar shall contain a "CI Runs" item that opens the CI Runs page. (Sources: IN-01, IN-03)
- **AC-081** [ubiquitous] The CI Runs page shall show for each run its time, repository, PR number, short commit SHA, agent, status, verdict, findings per severity, cost, duration and job link, newest first. (Sources: IN-01, IN-16b)
- **AC-082** [ubiquitous] The CI Runs page shall show "—" for a value the run does not have. (Sources: D-20)
- **AC-083** [event] When the user sets the period, agent, repository or status filter, the CI Runs page shall show only matching runs. (Sources: IN-20, D-20)
- **AC-084** [state] While the CI Runs page is visible, it shall request a sync every 60 seconds. (Sources: IN-10)
- **AC-085** [event] When the user activates Refresh, the CI Runs page shall request a sync at once. (Sources: IN-10)
- **AC-086** [unwanted] If a sync fails for any repository, then the CI Runs page shall keep the stored runs and name the repositories that failed. (Sources: D-19)
- **AC-087** [state] While no CI run is stored, the CI Runs page shall show an empty state that links to the agents. (Sources: IN-20, D-20)
- **AC-088** [event] When the user activates a job link, the browser shall open the GitHub job in a new tab. (Sources: IN-01)

### US-07 CI tab
- **AC-090** [ubiquitous] The CI tab shall list each installation with its repository, target, state, exported agent version, workflow version, last run status and last run time. (Sources: IN-01, IN-04)
- **AC-091** [ubiquitous] The CI tab shall show the number of active repositories next to its heading. (Sources: IN-04)
- **AC-092** [event] When the user expands an installation, the CI tab shall show its runs with the same values as the CI Runs page. (Sources: IN-01, D-21)
- **AC-093** [ubiquitous] The CI tab shall show the "Fail CI on" setting with the values never, critical, warning and any. (Sources: IN-01, D-21)
- **AC-094** [event] When the user changes "Fail CI on", the API shall store it as the agent's single gate setting, shared with the Config tab. (Sources: IN-01, IN-20)
- **AC-095** [state] While the bundle generated from the current agent differs from the exported one, the CI tab shall mark the installation "Outdated". (Sources: IN-16c)
- **AC-096** [event] When the user activates "Update CI config", the CI tab shall list the agent's installations with the outdated ones preselected. (Sources: IN-04, IN-16c)
- **AC-097** [event] When the user confirms the update, the API shall deliver a new bundle to each selected repository by AC-021 to AC-024 with its stored events and publishing option. (Sources: IN-16c)
- **AC-098** [unwanted] If an update fails for one repository, then the CI tab shall show the outcome per repository. (Sources: D-19)
- **AC-099** [state] While the agent has no installation, the CI tab shall show an empty state with "Add to CI". (Sources: IN-20, D-21)
- **AC-100** [state] While the CI tab is visible, it shall request a sync every 60 seconds. (Sources: IN-10)

## Edge cases
- **EC-01** The target repository is itself a fork (the demo flow) → PRs inside it are reviewed, because names are compared, not GitHub's "fork" flag: AC-045. GitHub disables Actions in forks until the user enables them: UX-02.
- **EC-02** PR from a fork of the target → job skipped. GitHub reports a skipped required check as success, so such a PR is **not** blocked: AC-045, NFR-07.
- **EC-03** Dependabot PR → repository Actions secrets are unavailable, the job fails with the secret's name: AC-047.
- **EC-04** The setup PR itself, or the PR that adds a second agent → no manifest in the base: AC-046.
- **EC-05** Setup PR closed without merge → installation stays pending; a new export starts from the default branch: AC-024, AC-032.
- **EC-06** Job re-run on GitHub → new attempt, new row: AC-065.
- **EC-07** Agent renamed after export → the installation keeps its slug, so the manifest path and check name stay: AC-056.
- **EC-08** Agent deleted in the studio → its installations go with it; its job in the repository keeps running until the next export, and its results are ignored: AC-026, AC-060.
- **EC-09** Agent has no skills → the bundle has no skill files, and the review runs: AC-007, AC-050.
- **EC-10** PR changes only `.devdigest/` or `.github/workflows/` → the runner drops these paths from the diff; no findings: AC-055.
- **EC-11** Result artifact expired or deleted before the first sync → recorded as failed, "result unavailable": AC-066.
- **EC-12** API restarts during a CI run → running CI runs are not in `agent_runs`, so the stale-run reaper does not touch them: AC-067.
- **EC-13** Kept workflow edits remove the artifact upload → no result arrives; a failed job is recorded, a successful one is not shown: AC-016, AC-066.
- **EC-14** Agent's provider changed after export → update is refused, the exported version keeps running: AC-006, AC-098.
- **EC-15** The user has write access and edits the workflow in a PR → see NFR-07.

## Non-functional requirements
- **NFR-01** [security] The GitHub token, the model key and secret values shall not appear in the bundle, the result, logs, API responses or posted comments. (Sources: IN-02)
- **NFR-02** [security] Every action used by the exported workflow is pinned to a full commit SHA with its version in a comment, and checkout does not persist credentials. (Sources: IN-02)
- **NFR-03** [limits] A result artifact is at most 1 MB compressed and `devdigest-result.json` at most 64 KB uncompressed; unpacking stops at the limit. (Sources: IN-07)
- **NFR-04** [limits] The first sync of an installation reads at most the 50 newest workflow runs; later syncs read only runs not yet final. (Sources: IN-10)
- **NFR-05** [security] No endpoint of this feature accepts a CI result from a caller, and the API stays bound to loopback. (Sources: IN-07)
- **NFR-06** [accessibility] The wizard is a focus-trapping dialog closed by Escape; steps, states, statuses and verdicts are given as text, not colour alone. (Sources: D-08)
- **NFR-07** [security] Known limit, stated in the setup documentation: a `pull_request` workflow file comes from the PR itself, so a person with write access can change it to read the secret or forge a result. DevDigest reduces this by AC-040 and AC-063; closing it needs required review of `.github/workflows/` and `.devdigest/`. (Sources: IN-11, IN-19)
- **NFR-08** [i18n] Every UI string comes from the message catalogue. (Sources: IN-20)
- **NFR-09** [observability] Each sync logs repositories read, runs stored, and runs rejected with reason. (Sources: IN-07)

## Module contracts
| ID | Producer → consumer | Channel (route, shared contract, MCP tool, DB table) | Data (fields, shape) | New / changed / existing | ACs |
|----|----------------------|--------------------------------------------------------|----------------------|--------------------------|-----|
| C-01 | server → client | Route: preview of an agent's bundle | in: repository, events, publishing option; out: files (path, contents or size, editable), slug, workflow-differs flag | new; extends `CiFile` | AC-007–AC-019, AC-036 |
| C-02 | client → server | `POST /agents/:id/export-ci`, `CiExportInput` / `CiExport` | adds the edited workflow text; base defaults to the repository's default branch; `target` accepts `gha` only; `files` action returns the zip | changed | AC-021–AC-035, AC-097 |
| C-03 | server → agent-runner | Files in the target repository: `AgentManifest`, skill files; workflow environment | manifest unchanged; environment adds the agent slug, the existing `DEVDIGEST_POST_AS`, head commit SHA and run identity | changed (environment) | AC-050–AC-053 |
| C-04 | agent-runner → server | `CiResultArtifact` in an Actions artifact, one per agent | adds agent slug, repository, head SHA, workflow run id, attempt, verdict, blockers, model, tokens in/out; counts per severity become required | changed | AC-057, AC-060–AC-064 |
| C-05 | server → client | `CiInstallation` | adds state, slug, agent version, workflow version, events, publishing option, setup PR URL, outdated flag, last run | changed | AC-032, AC-070, AC-090–AC-097 |
| C-06 | server → client | `CiRun`, list route with filters | adds repository, head SHA, agent id, verdict, counts per severity, failure reason; `github_url` points at the job | changed | AC-081–AC-083, AC-092 |
| C-07 | client → server | Route: request a sync | out: runs stored, repositories that failed with reason | new | AC-060, AC-071, AC-072, AC-084–AC-086, AC-100 |
| C-08 | GitHub → server | `GitHubClient` port | list workflow runs and jobs, download an artifact with a size cap, read a file from the default branch; commit from a fresh base | changed (port, adapter, mock) | AC-024, AC-036, AC-060–AC-070 |
| C-09 | server → DB | `ci_installations`, `ci_runs`, link to `agent_runs` | fields of C-05 and C-06; uniqueness per agent + repository, and per repository + run + attempt + agent | changed; needs a migration | AC-032, AC-061, AC-065 |
| C-10 | agent-runner → server | Built runner file | the API reads the built bundle from the local checkout | new | AC-019, AC-021 |

C-02, C-04, C-05 and C-06 change `server/src/vendor/shared/contracts/eval-ci.ts` and must be mirrored in `client/src/vendor/shared`, whose copy already lacks `AgentManifest`. `agent-runner` reads the server copy as source. `reviewer-core` and `mcp/` do not use these contracts. AC-069 changes read queries owned by the `reviews` and `pulls` server modules; it does not change their routes or the client's PR screens.

## Inputs and provenance
| ID | Kind | Reference | What it contributed |
|----|------|-----------|---------------------|
| IN-01 | user request | Requirements list, 2026-12-24 | Steps, target, files, events, publishing, branch, CI Runs and CI tab contents, ingest rule, worktree scope |
| IN-02 | user request | Flow list, 2026-12-24 | Secret handling, permissions review, gate and required check, verified link to repository / PR / SHA |
| IN-03 | design PNG | `specs/export-to-ci/3.png` | Wizard, step Target |
| IN-04 | design PNG | `specs/export-to-ci/4.png` | Agent CI tab |
| IN-05 | design PNG | `specs/export-to-ci/5.png` | Wizard, step Preview |
| IN-06 | design PNG | `specs/export-to-ci/6.png` | Wizard, step Install (attached twice, identical files) |
| IN-07 | user answer | Round 1, ingest | The server fetches results from GitHub |
| IN-08 | user answer | Round 1, agents per repository | Several agents, one workflow, one job each |
| IN-09 | user answer | Round 1, visibility | CI runs only in CI Runs and the CI tab |
| IN-10 | user answer | Round 3, sync | While a page is open, every 60 s, plus Refresh |
| IN-11 | user answer | Round 2, trust | Runner, manifest and skills come from the base commit |
| IN-12 | user answer | Round 2, YAML edits | Warn and ask |
| IN-13 | user answer | Round 2, provider | Block export of non-OpenRouter agents |
| IN-14 | user answer | Round 2, targets | GitHub Actions only |
| IN-15 | user answer | Round 3, memory | Export the file, without effect on the review |
| IN-16 | code | `agent-runner/.gitignore`, `agent-runner/package.json` | `dist/` is not committed; it is produced by a build |
| IN-16b | user answer | Round 3, findings | Counts per severity only |
| IN-16c | user answer | Round 3, updates | "Outdated" mark and a manual update PR |
| IN-17 | code | `agent-runner/src/run.ts`, `manifest.ts`, `index.ts`, `github.ts` | Pipeline, single-manifest limit, `DEVDIGEST_POST_AS`, hard-fail, APPROVE posted as COMMENT |
| IN-18 | code | `server/src/modules/reviews/run-executor.ts:207-252` | What a studio review sends to the engine |
| IN-19 | GitHub docs | docs.github.com/en/actions: "Securely using pull_request_target", "Using secrets in a workflow", "Using conditions to control job execution" | Workflow file comes from the PR merge commit; no secrets for forks and Dependabot; skipped job reports success |
| IN-20 | code | `client/messages/en/ci.json`; `server/src/db/schema/{ci,runs,agents}.ts`; `server/CLAUDE.md` (stale-run reaper) | Prepared UI texts and filters, existing tables, one gate field |
| IN-21 | user answer | Round 1, missing designs | Configure and CI Runs are designed from the requirements |

Design findings from the analysis:
| ID | Kind | Design | Finding | Resolved in |
|----|------|--------|---------|-------------|
| D-01 | gap | IN-03 | Three targets without a generator | AC-002 |
| D-02 | gap | IN-03 | No way to choose the target repository | AC-003, AC-004 |
| D-03 | corner case | IN-05 | "editable" shown only on the workflow; invalid YAML not covered | AC-008, AC-017 |
| D-04 | gap | IN-05, IN-06 | The runner is missing from the file list, "5 generated files" is therefore wrong | AC-007, AC-009, AC-019 |
| D-05 | gap | Configure (no design) | Options, defaults and empty choice | AC-011–AC-014 |
| D-06 | corner case | IN-05 | Configure follows Preview and changes a file that may be edited | AC-015, AC-016 |
| D-07 | gap | IN-05 | No loading or error state | AC-018 |
| D-08 | UX | IN-03 | Closing loses edits; keyboard use not shown | AC-020, NFR-06 |
| D-09 | corner case | IN-06 | Branch or PR already exists | AC-023, AC-024 |
| D-10 | corner case | IN-05 | Two agents with the same slug | AC-027 |
| D-11 | gap | IN-06 | Result, progress, GitHub error and missing token not shown | AC-028, AC-033–AC-035 |
| D-12 | gap | IN-04 | "Active" is undefined before the PR is merged | AC-032, AC-070 |
| D-13 | corner case | IN-05 | Workflow edited in the repository since the last export | AC-036 |
| D-14 | contract | IN-05 | GitHub's fork flag is true for all PRs inside a forked demo repository | AC-045 |
| D-15 | corner case | IN-05 | First run without manifest; missing secret | AC-046, AC-047 |
| D-16 | corner case | CI Runs (no design) | Failed job without a result; malformed result | AC-064, AC-066 |
| D-17 | corner case | CI Runs (no design) | Repeated and parallel syncs, runs in progress | AC-065, AC-067, AC-072 |
| D-18 | corner case | CI Runs (no design) | PR not imported | AC-068 |
| D-19 | gap | IN-04, CI Runs | Partial failure over several repositories | AC-071, AC-086, AC-098 |
| D-20 | gap | CI Runs (no design) | Columns, filters, empty state | AC-082, AC-083, AC-087 |
| D-21 | gap | IN-04 | History, gate setting and empty state required but not drawn | AC-092, AC-093, AC-099 |
| D-22 | contract | IN-05 | Design uses `OPENAI_API_KEY` and `devdigest/review-action@v1` | AC-029, AC-041 |
| D-23 | UX | IN-06 | "setup docs" link has no target page | AC-037 |

## Untrusted inputs
| Input | Enters at | Sink | Required handling | ACs |
|-------|-----------|------|-------------------|-----|
| PR diff, title, body | Runner, from GitHub | LLM prompt, posted review | Existing untrusted wrapping and grounding | AC-051, AC-052 |
| Files changed by the PR | Workflow checkout | Code execution with the key | Base commit only | AC-040, AC-045 |
| Result artifact | Sync, from GitHub | Zip reader, DB, rendered DOM | Size caps, schema check, origin check, rendered as text | AC-062–AC-064, NFR-03 |
| Edited workflow text | Export request | Commit to the target repository | Fixed path, YAML check, delivered only by PR or zip | AC-008, AC-017, AC-025 |
| Agent and skill names | Export | File paths, YAML, check name | Reduced to a slug; values escaped as YAML | AC-027, NFR-10 |
| Imported skill text | Export | Files in the target repository, LLM prompt | Same wrapping as in the studio | AC-051 |
| GitHub error text and URLs | Export, sync | Rendered DOM, log | Rendered as text; links only to `https://github.com` | AC-033, AC-088, NFR-01 |

- **NFR-10** [security] A slug contains only `a-z`, `0-9` and `-`, and exported paths never leave `.devdigest/` and `.github/workflows/`. (Sources: D-10)

## UX proposals
- **UX-01** [later] Concurrency in the workflow: a new push cancels the PR's older review — saves model cost; cost: cancelled runs appear as failed.
- **UX-02** [accepted] A setup page in `docs/` behind the "setup docs" link: enable Actions in a fork, add the secret, make the check required, limits of NFR-07 — the demo flow needs all four; cost: one document. Accepted → AC-037.
- **UX-03** [later] Remove an agent from a repository by a PR.
- **UX-04** [later] Show CI runs in the PR history with a "CI" mark, once the PR feed work is merged.
- **UX-05** [rejected] Inactive cards for other targets — IN-14.

## Open questions
None. The user approved this spec on 2026-12-24, including the behaviours chosen without a separate answer (D-02, D-05, D-09, D-12, D-13, D-15, D-16).
