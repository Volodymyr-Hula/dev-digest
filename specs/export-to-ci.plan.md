<!-- planner-plan -->
# Plan — Export to CI (wizard, agent CI tab, CI Runs, verified ingest)
Spec: specs/export-to-ci.md (SPEC-06)

## Handoff (read first)

Written for a fresh session that has only the files on disk. State on 2026-12-24: spec and plan are finished, **no code is written**, nothing is committed. `specs/export-to-ci.md`, `specs/export-to-ci.plan.md` and `specs/export-to-ci/` are untracked files in this worktree. The branch is `feat/export-to-ci` at `71e7884`, the same commit `feat/multi-agent-review` had when this work started.

### Start here
1. Run the `engineering-insights` skill (root and touched modules, plus `agent-runner/insights/INSIGHTS.md`), then read the spec and this plan.
2. Do "Environment" below, then phase 1 (T-001 → T-005) in order, then streams A, B, C, D1, D2 in parallel, T-019, tests, documents, review, demo.
3. Subagents stop at a turn limit (planner 20, `test-writer` 40). Give each one stream with its file list from "Task streams" and resume it with SendMessage if it stops early. The `implementer` agent does not write tests, documents, migrations, manifests or lockfiles: the main session does T-002, the `yaml` dependency of T-005 and the `package.json` part of T-008; `test-writer` does phase 3, `doc-writer` the `docs/` part of T-025.

### Boundaries
- Work only in `E:\projects\personal\dev-digest\devdigest-ci`. The parent folder `E:\projects\personal\dev-digest` is another checkout (`feat/multi-agent-review`) used by a parallel session; do not read it as this branch's code, do not write there and do not run git there. It has uncommitted `agent-runner` files (`insights/INSIGHTS.md`, `package-lock.json`) that are not part of this branch.
- Owned here: the `ci` module and its routes, the CI Runs page, the agent's CI tab, `agent-runner`. Not touched: the multi-agent run service and the PR feed.
- No commit, push or PR without the user's request; before a push, `pr-self-review`.
- Only the user can do the steps marked **USER** in T-027. Never ask for the value of a secret.

### User decisions (2026-12-24)
| Topic | Decision | Spec |
|---|---|---|
| Ingest | The server fetches the artifact from GitHub and verifies it; no inbound endpoint, no tunnel | IN-07 |
| Agents per repository | Several; one workflow, one job per agent | IN-08 |
| Visibility | CI runs only in CI Runs and the CI tab; PR history and cost exclude them | IN-09 |
| Missing designs (Configure, CI Runs) | Designed from the requirements | IN-21 |
| Code in CI | Runner, manifest and skills from the base commit; fork PRs skipped | IN-11 |
| Edited YAML vs Configure | Warn and ask | IN-12 |
| Provider | Block export unless OpenRouter | IN-13 |
| Targets | GitHub Actions only; no "coming soon" cards | IN-14 |
| Memory | Export the file, no effect on the review | IN-15 |
| Sync | Every 60 s while a page is open, plus Refresh | IN-10 |
| Findings | Counts per severity only | IN-16b |
| Agent changed after export | "Outdated" mark and a manual update PR | IN-16c |
| Spec | SPEC-06 approved by the user | — |

Chosen by Claude after the approval, not confirmed by the user in words: UX-02 (setup document) is included as AC-037 because NFR-07 needs it; UX-01 (cancel the older review on a new push) is `later`. The defaults under "Open questions" are also not confirmed.

### Environment
- Own database in the shared container, own ports: values in "Constraints". `API_PORT`, `WEB_PORT` and `DATABASE_URL` go to `server/.env`, `NEXT_PUBLIC_API_BASE` and `WEB_PORT` to `client/.env` (copy the `.env.example` files; both `.env` are git-ignored). The user enters keys and tokens.
- Do not use `./scripts/dev.sh`: it targets the shared defaults. Start the API with `pnpm dev` in `server/` and the web with `pnpm exec next dev -p 13200` in `client/` (`pnpm dev` there hardcodes 13000).
- The other session owns database `devdigest_multiagent` and ports 13101 / 13100. Do not touch it or the original `devdigest` database, and never remove the container `devdigest-postgres` or its volume (no `docker compose down -v`).
- Why separate databases: Drizzle's migrator compares only the newest applied timestamp, so on a shared database it silently skips an older migration of the other branch.
- Seen on 2026-12-24 in the shell of the planning session: Docker Desktop was not running; `pnpm` was not on PATH; Node was v26.15.1. So it is **unknown whether `devdigest_ci` exists**: check `pg_database`, create it only if it is missing, then apply migrations. pnpm must be version 10 (`INSIGHTS.md`, "Install `server/` and `client/` with pnpm 10").
- Windows trap: `src/db/migrate.ts` and `src/db/seed.ts` start only if `import.meta.url` equals `file://` + `process.argv[1]`, which is never true on Windows, so `pnpm db:migrate` and `pnpm db:seed` exit 0 without doing anything. Do not fix them in this branch. Call the exported `runMigrations(url)` and `seed(db)` from a throwaway script outside the repository, then check that tables and columns exist.

### The same trap in agent-runner
`agent-runner/src/index.ts:65-68` uses the same comparison. Read, not executed: on Windows it cannot match; in the target's Linux job the command is `node .devdigest/runner/index.js`, and whether the comparison survives ncc bundling is **unknown**. If it does not match, the job ends green without a review. This file belongs to this branch, so T-007 removes the comparison and T-008 proves it by running the built bundle.

### GitHub facts behind the design (docs.github.com, checked through Context7)
- `pull_request` runs the workflow file of the PR's merge commit, so a writer can change it (NFR-07).
- Secrets are not passed to fork PRs or Dependabot runs. A skipped job reports success, even when it is a required check.
- Actions are off in a new fork until the user enables them. The demo repository is a fork, and `head.repo.fork` is then true for its own PRs (inferred from the field's meaning), so compare `head.repo.full_name` with `github.repository`.
- `GITHUB_TOKEN` may not approve a PR; the runner already posts `APPROVE` as `COMMENT`.

## Coverage

Tasks are T-001…T-028 (see Tasks). Test files are created by T-020…T-024.
`unit` = `server/test/*.test.ts`, `it` = `server/test/*.it.test.ts`, `client` = colocated test, `runner` = `agent-runner/src/*.test.ts`, `smoke` = the built-bundle check of T-008, `manual` = T-027.

| AC / EC / NFR ID | Tasks | Test |
|---|---|---|
| AC-001 | T-016, T-018 | client `CiTab.test.tsx`, `ExportWizard.test.tsx` (step order) |
| AC-002 | T-001, T-016 | client `ExportWizard.test.tsx`; unit `ci-contracts.test.ts` (`target: 'circle'` rejected) |
| AC-003 | T-016 | client `ExportWizard.test.tsx` (preselected repository) |
| AC-004 | T-016 | client `ExportWizard.test.tsx` |
| AC-005 | T-016 | client `ExportWizard.test.tsx` (no Continue, link `?tab=config`) |
| AC-006 | T-012, T-014 | it `ci-export.it.test.ts` (409; mock GitHub has no calls) |
| AC-007 | T-010, T-016 | unit `ci-bundle.test.ts`; client `ExportWizard.test.tsx` |
| AC-008 | T-010, T-012, T-016 | unit `ci-bundle.test.ts` (one `editable`); client |
| AC-009 | T-010, T-016 | it `ci-export.it.test.ts` (`contents: null`, `size > 0`); client |
| AC-010 | T-010, T-011, T-016 | client `ExportWizard.test.tsx`; it `ci-export.it.test.ts` (one repo-scoped memory row → one line; a `global` row is absent) |
| AC-011 | T-016 | client `ExportWizard.test.tsx` (defaults; stored settings when installed) |
| AC-012 | T-001, T-016 | client; unit `ci-contracts.test.ts` (empty `triggers` rejected) |
| AC-013 | T-016 | client `ExportWizard.test.tsx` (radio group, default) |
| AC-014 | T-005, T-016 | client `ExportWizard.test.tsx` |
| AC-015 | T-016 | client `ExportWizard.test.tsx` (second preview request) |
| AC-016 | T-016 | client `ExportWizard.test.tsx` (both answers) |
| AC-017 | T-012, T-016 | client; it `ci-export.it.test.ts` (invalid YAML → 422, no commit) |
| AC-018 | T-016 | client `ExportWizard.test.tsx` (Retry) |
| AC-019 | T-009, T-012 | it `ci-export.it.test.ts` (bundle source returns null → message has `pnpm build`) |
| AC-020 | T-016 | client `ExportWizard.test.tsx` (close and Escape) |
| AC-021 | T-006, T-012 | unit `github-adapter-ci.test.ts`; it `ci-export.it.test.ts` |
| AC-022 | T-006, T-012 | it `ci-export.it.test.ts` (title, base = GitHub default branch `trunk`) |
| AC-023 | T-006, T-012 | unit `github-adapter-ci.test.ts` (parent = branch head); it (no second PR) |
| AC-024 | T-006, T-012 | unit `github-adapter-ci.test.ts` (branch exists, parent = base head, force) |
| AC-025 | T-012 | it `ci-export.it.test.ts` (branch is a constant; every commit call checked) |
| AC-026 | T-010, T-012 | unit `ci-workflow.test.ts` (two jobs); it |
| AC-027 | T-010, T-011, T-012 | unit `ci-bundle.test.ts`; it (two agents "Sec Rev" / "sec-rev") |
| AC-028 | T-016 | client `ExportWizard.test.tsx` |
| AC-029 | T-016 | client `ExportWizard.test.tsx` |
| AC-030 | T-001, T-016 | client `ExportWizard.test.tsx` (no password / key input in any step) |
| AC-031 | T-012, T-016 | it `ci-export.it.test.ts` (unzipped entries = committed files); client |
| AC-032 | T-002, T-011, T-012 | it `ci-export.it.test.ts` (two exports → one row, new settings, `pending`) |
| AC-033 | T-006, T-012 | it `ci-export.it.test.ts` (commit fails, PR fails → 502, no row) |
| AC-034 | T-016 | client `ExportWizard.test.tsx` |
| AC-035 | T-016 | client `ExportWizard.test.tsx` |
| AC-036 | T-006, T-012, T-016 | it `ci-export.it.test.ts` (same / different / absent file); client |
| AC-037 | T-016, T-025 | client `ExportWizard.test.tsx` (href); manual review of the document |
| AC-040 | T-010 | unit `ci-workflow.test.ts` |
| AC-041 | T-010 | unit `ci-workflow.test.ts` (allow-list of `uses:`) |
| AC-042 | T-010 | unit `ci-workflow.test.ts` (`on` has one key) |
| AC-043 | T-010 | unit `ci-workflow.test.ts` |
| AC-044 | T-010 | unit `ci-workflow.test.ts` |
| AC-045 | T-010 | unit `ci-workflow.test.ts`; manual |
| AC-046 | T-010 | unit `ci-workflow.test.ts` (run the guard script text); manual (setup PR) |
| AC-047 | T-007 | runner `main.test.ts`; smoke |
| AC-048 | T-010 | unit `ci-workflow.test.ts` (secret appears in one step `env` only) |
| AC-050 | T-007, T-010 | runner `manifest.test.ts` (two manifests, slug picks one) |
| AC-051 | T-010, T-012 | it `ci-export.it.test.ts` (manifest equals agent row; skill files equal `renderSkillsForPrompt` texts); runner `run.test.ts` (existing parity case) |
| AC-052 | T-007 | runner `run.test.ts` (existing grounding cases stay green) |
| AC-053 | T-007, T-010 | runner `run.test.ts` (three modes); unit `ci-workflow.test.ts` (`DEVDIGEST_POST_AS`) |
| AC-054 | T-007 | runner `run.test.ts` (exit 1) |
| AC-055 | T-007 | runner `run.test.ts` (exit 0) |
| AC-056 | T-010, T-012 | unit `ci-workflow.test.ts`; it (rename the agent, export again → same job name) |
| AC-057 | T-007, T-010 | unit `ci-workflow.test.ts` (upload `if`); manual (blocked run is ingested) |
| AC-058 | T-007 | runner `run.test.ts` (existing hard-fail case; posting failure) |
| AC-060 | T-006, T-013 | it `ci-sync.it.test.ts` |
| AC-061 | T-002, T-011, T-013 | it `ci-sync.it.test.ts` (both rows, linked) |
| AC-062 | T-013 | it `ci-sync.it.test.ts` (other path, other event, other head repository) |
| AC-063 | T-010, T-013 | unit `ci-verify.test.ts` (one case per field); it |
| AC-064 | T-001, T-010, T-013 | unit `ci-verify.test.ts`; it |
| AC-065 | T-002, T-011, T-013 | it `ci-sync.it.test.ts` (sync twice; new attempt → new row) |
| AC-066 | T-013 | it `ci-sync.it.test.ts` (`failure`, `cancelled`, `timed_out`) |
| AC-067 | T-013 | it `ci-sync.it.test.ts` (`running`, no `agent_runs` row, then completed) |
| AC-068 | T-013, T-017 | it `ci-sync.it.test.ts`; client `CiRunsTable.test.tsx` |
| AC-069 | T-015 | it `ci-source-filter.it.test.ts` (history, active list, cost) |
| AC-070 | T-013 | it `ci-sync.it.test.ts` |
| AC-071 | T-013 | it `ci-sync.it.test.ts` (repo A throws, repo B stored) |
| AC-072 | T-013 | it `ci-sync.it.test.ts` (two parallel calls → one read, same outcome) |
| AC-080 | T-005, T-017 | client `app-shell/helpers.test.ts` |
| AC-081 | T-011, T-017 | client `CiRunsTable.test.tsx`; it (order) |
| AC-082 | T-017 | client `CiRunsTable.test.tsx` |
| AC-083 | T-011, T-014, T-017 | it `ci-sync.it.test.ts` (each filter); client `CiRunsView.test.tsx` |
| AC-084 | T-005, T-017 | client `CiRunsView.test.tsx` (fake timers) |
| AC-085 | T-005, T-017 | client `CiRunsView.test.tsx` |
| AC-086 | T-017 | client `CiRunsView.test.tsx` |
| AC-087 | T-017 | client `CiRunsView.test.tsx`; e2e `15-ci.flow.json` |
| AC-088 | T-017 | client `CiRunsTable.test.tsx` (`target`, `rel`, `https://github.com/` only) |
| AC-090 | T-011, T-018 | client `CiTab.test.tsx` |
| AC-091 | T-018 | client `CiTab.test.tsx` (pending is not counted) |
| AC-092 | T-017, T-018 | client `CiTab.test.tsx` (same `CiRunsTable`) |
| AC-093 | T-018 | client `CiTab.test.tsx` |
| AC-094 | T-018 | client `CiTab.test.tsx` (`PUT /agents/:id`, `ci_fail_on`) |
| AC-095 | T-010, T-012, T-018 | it `ci-export.it.test.ts` (edit prompt / skill / gate → `outdated`); client |
| AC-096 | T-018 | client `UpdateCiDialog.test.tsx` |
| AC-097 | T-012, T-018 | client `UpdateCiDialog.test.tsx` (stored settings in the body); it |
| AC-098 | T-018 | client `UpdateCiDialog.test.tsx` (one of two fails) |
| AC-099 | T-018 | client `CiTab.test.tsx`; e2e `15-ci.flow.json` |
| AC-100 | T-005, T-018 | client `CiTab.test.tsx` |
| EC-01 | T-010, T-025 | unit `ci-workflow.test.ts` (no `.fork` in the text); manual |
| EC-02 | T-010, T-025 | unit `ci-workflow.test.ts`; documented |
| EC-03 | T-007, T-025 | runner `main.test.ts` |
| EC-04 | T-010 | manual (setup PR check is green with the notice) |
| EC-05 | T-012, T-013 | it `ci-export.it.test.ts` |
| EC-06 | T-013 | it `ci-sync.it.test.ts` |
| EC-07 | T-012 | it `ci-export.it.test.ts` (same case as AC-056) |
| EC-08 | T-002, T-013 | it `ci-sync.it.test.ts` (delete agent → installation gone, runs stay, new results ignored) |
| EC-09 | T-010 | unit `ci-bundle.test.ts` |
| EC-10 | T-007 | runner `diff.test.ts` (existing), `run.test.ts` (empty diff after stripping) |
| EC-11 | T-013 | it `ci-sync.it.test.ts` (expired; deleted) |
| EC-12 | T-013 | it `ci-sync.it.test.ts` (running row survives a second `buildApp`) |
| EC-13 | T-013 | it `ci-sync.it.test.ts` (success without upload step → no row) |
| EC-14 | T-012, T-018 | it (409); client `UpdateCiDialog.test.tsx` |
| EC-15 | T-025 | none: documented limit |
| NFR-01 | T-006, T-007, T-012, T-013 | it `ci-export.it.test.ts`, `ci-sync.it.test.ts` (sentinel token absent from bundle, responses, log); runner `main.test.ts` |
| NFR-02 | T-010 | unit `ci-workflow.test.ts` (40-hex SHA + version comment; `persist-credentials: false`) |
| NFR-03 | T-006, T-010, T-013 | unit `github-adapter-ci.test.ts` (streamed cap), `ci-verify.test.ts` (zip bomb) |
| NFR-04 | T-013 | it `ci-sync.it.test.ts` (60 runs → 50 read; second sync reads no jobs) |
| NFR-05 | T-014 | it `ci-sync.it.test.ts` (route table: `POST /ci-runs/sync` ignores a body) |
| NFR-06 | T-016, T-017, T-018 | client `ExportWizard.test.tsx` (focus, Escape, "Step 2 of 4"), `CiRunsTable.test.tsx` (text status) |
| NFR-07 | T-025 | none: documented limit |
| NFR-08 | T-005, T-016, T-017, T-018 | review; client tests render through the real `ci.json` |
| NFR-09 | T-013 | it `ci-sync.it.test.ts` (captured logger) |
| NFR-10 | T-010 | unit `ci-bundle.test.ts` (names with `../`, Cyrillic, emoji, empty) |

## Context

All statements are `verified` (read in this planning run) unless marked otherwise. Paths are relative to the worktree.

**Existing CI skeleton**
- `server/src/db/schema/ci.ts:4-26`: `ci_installations` (agent, repo, target, date) and `ci_runs` (installation, PR number, status, cost …). Nothing in `server/src` outside `db/schema*` uses them.
- `server/src/vendor/shared/contracts/eval-ci.ts:56-162`: `CiTarget`, `CiFile`, `AgentManifest`, `CiExportInput` (`base: z.string().default('main')`, line 104), `CiInstallation`, `CiExport`, `CiRunStatus`, `CiRun`, `CiResultArtifact`. Only `agent-runner` uses `AgentManifest` / `CiResultArtifact`.
- `client/src/vendor/shared/contracts/eval-ci.ts:56-133`: the same block without `AgentManifest`; `ConformanceInput.provider` also drifted (line 143). Leave that second drift alone.
- `server/src/db/schema/runs.ts:25`: `source: text('source', { enum: ['local', 'ci'] })`; `agentId` and `prId` are nullable, `set null` on delete (lines 13-14).

**GitHub adapter**
- `server/src/adapters/github/octokit.ts:266-332` `commitFiles`: `catch {` at line 284 treats every `getRef` error as "branch missing"; an existing branch is always the parent (line 282, conflicts with AC-024); the whole operation runs inside one `withRetry` + 30 s timeout and updates the ref with `force: true`.
- `server/src/platform/resilience.ts:35-44`: retries happen for 429, 5xx and `ECONNRESET`/`ETIMEDOUT`/`ENOTFOUND`; `TimeoutError` has no status or code, so it is **not** retried, but the abandoned request keeps running (`Promise.race`, line 20). Consequences for writes: see Risks R-04.
- `server/src/vendor/shared/adapters.ts:121-177`: `OpenPrPayload`, `CommitFilesPayload`, `GitHubClient`; mock at `server/src/adapters/mocks.ts:151-281`. A grep in `server/{src,test}` finds no caller of `commitFiles`, so its behaviour may change freely.
- `server/src/adapters/http/index.ts:154-166` `readCapped`: the pattern for a streamed size cap.
- Context7 `/octokit/plugin-rest-endpoint-methods.js`, `docs/actions/*`: `actions.listWorkflowRuns({ owner, repo, workflow_id })` accepts a file name; `actions.listJobsForWorkflowRun`; `actions.downloadArtifact` answers with a redirect that "expires after 1 minute".
- Not verified: the `filter: 'all'` parameter and the `run_attempt`, `steps[]` and `html_url` fields of jobs, and the `path`, `head_repository`, `head_branch` and `pull_requests` fields of runs. They are known from GitHub REST; T-006 confirms them in the octokit types (typecheck proves it).

**Agent runner**
- `agent-runner/src/index.ts:65-68`: `import.meta.url === \`file://${process.argv[1]}\`` decides whether anything runs. When it is false the process exits 0 silently.
- `agent-runner/package.json:5,9`: `"type": "module"`, `ncc build src/index.ts -o dist`; pnpm lockfile; `dist/` is generated and ignored (`README.md:80`).
- Context7 `/vercel/ncc` (configuration, "Output artifact generation rules"): an ESM build also emits `package.json` with `{"type": "module"}`; a CJS build rewrites `import.meta.url` to `pathToFileURL(__filename)`. Whether a `.ts` entry in a `type: module` package gives ESM or CJS is **not verified**; T-008 records it.
- `agent-runner/insights/INSIGHTS.md:10` says "`node dist/index.js` runs standalone"; it does not show output, so it is not proof that `main()` ran.
- `agent-runner/src/manifest.ts:40-44` throws for more than one manifest. `src/skills.ts:18` reads `skills/${slug}.md`. `src/run.ts:142-156` writes the result **before** posting. `src/context.ts:75-92` takes title/body from the event payload. `src/diff.ts:21` already drops `.devdigest/` and `.github/workflows/`.
- `agent-runner/src/github.ts:70`: `APPROVE` is posted as `COMMENT`.
- No workflow in `.github/workflows/` covers `agent-runner` (Glob). `agent-runner/insights/INSIGHTS.md:14`: `reviewer-core/node_modules` must be installed for its typecheck.

**Studio inputs for AC-051**
- `server/src/modules/reviews/run-executor.ts:209-210,227-233,244`: `linkedSkills` → `renderSkillsForPrompt` → `skills.texts`; `strategy: agent.strategy ?? REVIEW_STRATEGY`.
- `server/src/platform/skill-prompt.ts:19`: `renderSkillsForPrompt` already lives in `platform/`, so the `ci` module may import it. No boundary problem and no change in `run-executor.ts`.
- `server/src/modules/agents/repository.ts:76,129-139,209`: `getById`, `update` (a config change, including `ciFailOn`, bumps the version), `linkedSkills`. Available as `container.agentsRepo`.
- `server/src/modules/skills/import.ts:194-232`: `InflateLimitError`, `inflateEntryCapped` — zip reading with a hard output cap. It sits in another module, so it moves to `platform/` (T-009).

**AC-069 queries**
- `server/src/modules/reviews/repository/run.repo.ts:10-38,41-57`: `activeRunsForPull`, `listRunsForPull`; both filter `kind = 'review'`, not `source`.
- `server/src/modules/pulls/routes.ts:138-147`: cost rows filter `status = 'done'` and non-null cost. A grep for `agentRuns` in `server/src` shows only `reviews`, `pulls`, `brief` and `intent`; the last two address rows by id.

**Server patterns**
- `server/src/platform/container.ts:268-277`: lazy service getter with narrow deps (`evalsService`). `:312-320`: `github()` throws `ConfigError` without a token.
- `server/src/platform/errors.ts:19-46`: `NotFoundError` 404, `ValidationError` 422, `ConflictError` 409, `ExternalServiceError` 502.
- `server/src/modules/repos/repository.ts:24`: unique repo per workspace by `full_name`; `repos.default_branch` at `db/schema/repos.ts:15`.
- `server/INSIGHTS.md:16,32,40`: route ZodErrors are 422; a Drizzle error message goes through `safeDbError`; no `.parse` for service-level guards.

**Client patterns**
- `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx:16-31,constants.ts:11-16}`: tab list and switch.
- `client/src/components/focus-modal/FocusModal.tsx`: focus trap, Escape, veto by the owner (`FocusModal.test.tsx:76-135`). `client/src/vendor/ui/kit/Modal.tsx` alone has neither. `client/src/vendor/ui/ExportWizardSteps.tsx:6`: step indicator `{ step, labels }`; step state is colour/icon only.
- `client/src/vendor/ui/nav.ts:21-39`: groups WORKSPACE and SKILLS LAB; no GLOBAL group. `client/src/components/app-shell/helpers.ts:39` maps `/ci-runs`; `client/messages/en/shell.json:28` has the label.
- `client/src/lib/hooks/core.ts:58-64` `useSecretsStatus`, `:67` `useRepos`, `:102-111` 60 s `refetchInterval` pattern.
- `client/messages/en/ci.json`: existing texts. Wrong for this spec: `exportWizard.blockMergeTitle/blockMergeDesc` (GitHub App), targets `circle`/`jenkins`/`cli`, `repoHint`, `ciTab.empty`, whole `publishDialog`.
- `client/package.json` has no `yaml`; `server/package.json:31,40` has `fflate` and `yaml`.
- `specs/export-to-ci/4.png`: CI tab with heading "CI deployment", chip "Active in 2 repos", buttons "Update CI config" and "Add to CI", rows per repository, dashed "Add repository"; sidebar group GLOBAL holds "CI Runs".
- Context7 `/actions/upload-artifact` v4 README: artifacts are immutable, the same name fails unless `overwrite: true`; `if-no-files-found: ignore` exists.

## Constraints
- See also "Handoff" at the top of this file.
- Work only in the worktree `devdigest-ci`. Database `postgres://devdigest:devdigest@localhost:55432/devdigest_ci`, `API_PORT=13201`, `WEB_PORT=13200`, `NEXT_PUBLIC_API_BASE=http://localhost:13201`, client `next dev -p 13200`. E2E: `E2E_PG_CONTAINER=devdigest-e2e-ci E2E_PG_PORT=5442 E2E_API_PORT=3121 E2E_WEB_PORT=3120`.
- On Windows `src/db/migrate.ts` and `src/db/seed.ts` exit 0 without doing anything. Do not fix them. Call the exported `runMigrations` / `seed`, then check that the columns exist.
- Migration and lockfiles only through their tools. `server/src/db/migrations/0022_*` may collide with the other branch; see Overlap.
- Onion rules: routes call one service method; SQL in `ci/repository.ts`; adapters built in `container.ts`; new services take narrow deps.
- Contracts change in `server/src/vendor/shared` and are mirrored in `client/src/vendor/shared`. `reviewer-core` only mentions one of the changed names in a comment or type (no behaviour change; confirm with its typecheck). `agent-runner` reads the server copy as source.
- `reviews/run-executor.ts`, the PR feed and the multi-agent service are not touched.
- `agent-runner`: pnpm; the package keeps "no octokit" and reads `process.env` itself.
- A PAT needs: Contents write, Pull requests write, **Workflows write** (the commit adds `.github/workflows/`), Actions read. GitHub rejects the commit without Workflows; AC-033 shows that reason.

## Assumptions
1. **Two runner files.** `.devdigest/runner/package.json` (`{"type": …}`, matching the built format) is exported next to `index.js`. Without it Node picks the module type from the target repository's root `package.json`, so the same bundle works in one repository and crashes in another.
2. **Skill files are namespaced:** `.devdigest/skills/<agent-slug>--<skill-slug>.md`. Slugs never contain `--` on their own, so two agents never overwrite each other's skill text. Two skills of one agent with the same slug get distinct suffixes (`-2`, `-3`). The manifest schema does not change.
3. **Events are shared in one workflow.** `on.pull_request.types` is the union over all installed agents and jobs are not filtered by event. A per-job event filter would create a *skipped* check, which GitHub reports as success, and could unblock a PR that the same check had failed (G-03).
4. **Status versus verdict.** `succeeded` / `no_findings` mean "the review completed"; a blocked PR has status `succeeded` and verdict `request_changes`. `failed` means no trustworthy result.
5. **Result plus a failed job.** The runner writes the result before posting. If the job concluded `failure` but the result's verdict is not `request_changes`, the run is stored as `failed` with the job's conclusion (AC-066), without an `agent_runs` row.
6. **No token:** the preview still works for the zip path; `workflow_differs` is then `null` ("could not be checked"). A sync without a token returns every repository as failed.
7. **Zip transport:** the `files` action answers JSON with `zip_base64`, so `apiFetch` and one response contract are enough; the browser builds the download.
8. **Workflow version** is an integer constant of the generator, stored at export.
9. **Keeping edits** (AC-016) discards the new option: the control returns to its previous value, so stored settings never contradict the file.
10. `.devdigest/memory.jsonl` is built from the `memory` table (`server/src/db/schema/knowledge.ts:9`): rows of the workspace with `scope = 'repo'` and the target repository's `repo_id`, ordered by `created_at, id`, one JSON object `{ kind, content, confidence }` per line. `global` / `team` rows, embeddings and `sources` are not exported. Nothing writes this table today, so the file normally holds one newline. The runner never reads it (user decision IN-15).
11. Re-exporting an active installation makes it `pending` again, by the letter of AC-032; the next sync sets it back when the manifest is on the default branch.

## Open questions
None blocks the start. Each has a default above or here.
- [NEEDS CLARIFICATION: AC-011 / AC-026 — events per agent cannot be honoured safely in one shared workflow (Assumption 3). Default: the union applies to all agents, and the Configure step says so when other agents are installed.]
- [NEEDS CLARIFICATION: AC-024 + AC-026 — if agent A's setup PR was closed without merge and agent B is exported, the new workflow has a job for A but the commit has no manifest for A. A's job then ends green with the notice forever. Default: follow the spec; the CI tab keeps A "Pending".]
- [NEEDS CLARIFICATION: AC-032 / AC-091 — re-export makes an active installation pending, so "Active in N repos" drops until the next sync (≤ 60 s). Default: follow the spec.]
- [NEEDS CLARIFICATION: AC-070 / AC-095 — after "Update CI config" the old manifest is still on the default branch, so the next sync marks the installation active, and "Outdated" (exported vs current) disappears before the update PR is merged. Default: follow the spec; the row keeps the link to the last setup PR, and T-018 labels the version as "exported", not "running".]
- [NEEDS CLARIFICATION: AC-046 + AC-055 — a required check is green while the manifest is missing. Between the setup PR and its merge nothing blocks. Default: follow the spec; the document says to make the check required after the merge.]
- [NEEDS CLARIFICATION: NFR-04 + EC-06 — a re-run of a workflow run that is no longer among the newest listed runs is not discovered. Default: accept, documented.]
- [NEEDS CLARIFICATION: AC-051 — it covers prompt, model, strategy, gate and skills. The trusted task rules (`REVIEW_TASK_RULES`, `server/src/modules/reviews/constants.ts:19`) are sent by the studio but not by the runner (`agent-runner/src/run.ts:126`). Default: not changed; it is a separate parity task.]

Spec contradictions that the design resolves without a decision:
- EC-11 (deleted artifact → failed) and EC-13 (successful job without upload → not shown) look the same from the artifact list. The job's `steps[]` separates them: upload step succeeded but no artifact → "result unavailable"; no such step, or it was skipped → not shown.
- The "Runner" term names one file; Assumption 1 adds a second.

## Design

### Shared

#### Contract changes (`server/src/vendor/shared/contracts/eval-ci.ts`, mirror in the client; T-001)
`AgentManifest` stays as it is on the server and is copied to the client. `CiTarget` and `CiRunStatus` stay.

```ts
export const CiTrigger = z.enum(['opened', 'synchronize', 'reopened']);
export const CiPostAs = z.enum(['github_review', 'pr_comment', 'none']);
export const CiInstallationState = z.enum(['pending', 'active']);
export const CI_WORKFLOW_MAX_CHARS = 65_536;

export const CiFile = z.object({
  path: z.string(),
  contents: z.string().nullable(),          // null = shown by size only (the runner)
  size: z.number().int().nonnegative(),     // UTF-8 bytes
  editable: z.boolean().default(false),
});

export const CiPreviewInput = z.object({
  repo: z.string().min(1),                  // "owner/name", an imported repository
  post_as: CiPostAs.default('github_review'),
  triggers: z.array(CiTrigger).min(1).default(['opened', 'synchronize']),
});
export const CiPreview = z.object({
  slug: z.string(),
  files: z.array(CiFile),
  workflow_differs: z.boolean().nullable(), // null = GitHub could not be read
});

export const CiExportInput = CiPreviewInput.extend({
  target: z.literal('gha').default('gha'),
  action: z.enum(['open_pr', 'files']).default('open_pr'),
  base: z.string().min(1).optional(),       // omitted = default branch; any other branch → 422
  workflow: z.string().max(CI_WORKFLOW_MAX_CHARS).optional(), // only when edited
});

export const CiInstallation = z.object({
  id: z.string(), agent_id: z.string(), repo: z.string(), target_type: CiTarget,
  installed_at: z.string(), state: CiInstallationState, slug: z.string(),
  agent_version: z.number().int(), workflow_version: z.number().int(),
  triggers: z.array(CiTrigger), post_as: CiPostAs,
  pr_url: z.string().nullable(), outdated: z.boolean(),
  last_run: z.object({ status: CiRunStatus, ran_at: z.string().nullable() }).nullable(),
});
export const CiExport = z.object({
  installation: CiInstallation, files: z.array(CiFile),
  pr_url: z.string().nullable(), zip_base64: z.string().nullable(),
});

export const CiRun = z.object({
  id: z.string(), ci_installation_id: z.string().nullable(),
  repo: z.string(), repo_id: z.string().nullable(),   // set only when the PR is imported (AC-068)
  pr_number: z.number().int().nullable(), head_sha: z.string().nullable(),
  agent_id: z.string().nullable(), agent: z.string(),
  status: CiRunStatus, verdict: Verdict.nullable(), failure_reason: z.string().nullable(),
  findings_count: z.number().int().nullable(), critical: z.number().int().nullable(),
  warning: z.number().int().nullable(), suggestion: z.number().int().nullable(),
  blockers: z.number().int().nullable(), cost_usd: z.number().nullable(),
  duration_s: z.number().nullable(), ran_at: z.string().nullable(),
  github_url: z.string().nullable(), source: z.literal('ci'),
});
export const CiRunsQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).optional(),
  agent_id: z.string().uuid().optional(), repo: z.string().optional(),
  status: CiRunStatus.optional(), installation_id: z.string().uuid().optional(),
});
export const CiSyncResult = z.object({
  runs_stored: z.number().int(),
  failed: z.array(z.object({ repo: z.string(), reason: z.string() })),
});

const count = z.number().int().min(0).max(100_000);
export const CiResultArtifact = z.object({
  agent: z.string().min(1).max(200), agent_slug: z.string().regex(/^[a-z0-9-]{1,64}$/),
  repo: z.string().max(200), pr_number: z.number().int().positive(),
  head_sha: z.string().regex(/^[0-9a-f]{40}$/),
  workflow_run_id: z.number().int().positive(), run_attempt: z.number().int().positive(),
  verdict: Verdict, findings_count: count, critical: count, warning: count, suggestion: count,
  blockers: count, model: z.string().min(1).max(200),
  tokens_in: z.number().int().nonnegative().nullable(), tokens_out: z.number().int().nonnegative().nullable(),
  cost_usd: z.number().nonnegative().nullable(), duration_ms: z.number().int().nonnegative(),
  version: z.string().max(40).nullish(),
});
```

Export the inferred types, and `z.input` body types for the hooks as today. Everything else in the file stays untouched. Bounds above `int4` (`tokens_*`, `duration_ms`) must be rejected as "invalid result", so add `.max(2_147_483_647)`.

#### API (new module `server/src/modules/ci`)
| Route | In | Out | Errors |
|---|---|---|---|
| `POST /agents/:id/ci/preview` | `CiPreviewInput` | `CiPreview` | 404 agent / repository; 409 provider; 503 `runner_not_built` |
| `POST /agents/:id/export-ci` | `CiExportInput` | `CiExport` | same, plus 422 invalid YAML or `base`; 502 with GitHub's reason; 500 `config_error` without a token (`open_pr`) |
| `GET /agents/:id/ci-installations` | — | `CiInstallation[]` | 404 |
| `GET /ci-runs` | `CiRunsQuery` | `CiRun[]`, newest first, at most 500 | 422 |
| `POST /ci-runs/sync` | no body | `CiSyncResult` | never fails because of one repository |

"Fail CI on" uses the existing `PUT /agents/:id` with `ci_fail_on` (AC-094).

#### Port (`server/src/vendor/shared/adapters.ts`; T-003)
```ts
interface CommitFilesPayload { /* existing fields */ startFrom?: 'branch' | 'base' } // default 'branch'
interface GitHubWorkflowRun { id: number; attempt: number; path: string; event: string;
  status: string; headSha: string; headBranch: string | null; headRepo: string | null;
  pullNumbers: number[]; createdAt: string }
interface GitHubWorkflowJob { id: number; runId: number; attempt: number; name: string;
  status: string; conclusion: string | null; startedAt: string | null; completedAt: string | null;
  htmlUrl: string | null; steps: { name: string; conclusion: string | null }[] }
interface GitHubArtifact { id: number; name: string; sizeBytes: number; expired: boolean }
type ArtifactDownload = { ok: true; bytes: Uint8Array } | { ok: false; reason: 'too_large' | 'gone' };

// GitHubClient additions
getDefaultBranch(repo): Promise<string>;                                   // GET /repos
getFileText(repo, path, ref): Promise<string | null>;                      // null only on 404
listWorkflowRuns(repo, workflowFile, opts: { page: number; perPage: number }): Promise<GitHubWorkflowRun[]>; // event=pull_request; 404 → []
listWorkflowJobs(repo, runId): Promise<GitHubWorkflowJob[]>;               // all attempts
listRunArtifacts(repo, runId): Promise<GitHubArtifact[]>;
downloadArtifact(repo, artifactId, opts: { maxBytes: number }): Promise<ArtifactDownload>;
listPullsForBranch(repo, branch): Promise<{ number: number; head_sha: string }[]>; // state=all, same repository
```
`openPullRequest` and `findOpenPr` keep their shape. The mock gets canned data and call logs for each new method.

#### Data model (`server/src/db/schema/ci.ts`, generated migration; T-002)
- `ci_installations`: add `workspace_id` (FK cascade), `slug`, `state` (`pending|active`, default `pending`), `agent_version`, `workflow_version`, `triggers` jsonb, `post_as`, `pr_url` null, `bundle_hash`, `runner_hash`, `workflow_hash`, `settled_runs` jsonb default `[]` (`"<runId>:<attempt>"`, newest 300 kept). Unique `(agent_id, repo)`; unique `(workspace_id, repo, slug)`.
- `ci_runs`: add `workspace_id` (FK cascade), `repo`, `agent_id` (FK set null), `agent_name`, `agent_slug`, `agent_run_id` (FK `agent_runs` set null, unique), `pr_id` (FK set null), `head_sha`, `workflow_run_id` bigint (`mode: 'number'`), `run_attempt`, `verdict`, `critical`, `warning`, `suggestion`, `blockers`, `duration_ms`, `failure_reason`. `status` becomes NOT NULL. `source` stays, always `'ci'`. Unique `(workspace_id, repo, workflow_run_id, run_attempt, agent_slug)`; indexes `(workspace_id, ran_at)`, `(ci_installation_id)`, `(agent_id)`, `(pr_id)`.
- Both tables have no writer today, so the NOT NULL columns need no default (inferred from the grep above). `agent_runs` does not change.

#### Files in the target repository
```
.devdigest/agents/<agent-slug>.yaml
.devdigest/skills/<agent-slug>--<skill-slug>.md     (0..n; the exact renderSkillsForPrompt text)
.devdigest/memory.jsonl
.devdigest/runner/index.js
.devdigest/runner/package.json
.github/workflows/devdigest-review.yml
```

#### Workflow ↔ runner ↔ sync protocol
| Item | Value |
|---|---|
| Workflow file | `.github/workflows/devdigest-review.yml` |
| Job id / name (= check name) | `review-<slug>` / `DevDigest review (<slug>)` |
| Upload step name | `Upload DevDigest result` |
| Artifact name | `devdigest-result-<slug>-<run_attempt>` (v4 artifacts are immutable, so the attempt is in the name) |
| File in the artifact | `devdigest-result.json` |
| Runner env | `DEVDIGEST_AGENT_SLUG`, `DEVDIGEST_POST_AS`, `DEVDIGEST_HEAD_SHA`, `DEVDIGEST_RESULT_PATH`, `PR_NUMBER`, `GITHUB_TOKEN`, `OPENROUTER_API_KEY`; GitHub's own `GITHUB_REPOSITORY`, `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`, `GITHUB_EVENT_PATH` |

`DEVDIGEST_RESULT_PATH` is `${{ runner.temp }}/devdigest-result.json`, so a file committed to the repository can never be uploaded as a result.

#### Integration
The client needs only the contracts and the API table; the runner needs only `CiResultArtifact` and the env table; the server needs the port. After phase 1 all streams run in parallel.

### Backend

#### Affected files
| File | Change | Reason |
|---|---|---|
| `server/src/vendor/shared/contracts/eval-ci.ts`, `server/src/vendor/shared/adapters.ts` | modify | contracts, port |
| `server/src/db/schema/ci.ts`, `server/src/db/migrations/*` (generated), `server/src/db/rows.ts` | modify | data model, row types |
| `server/src/adapters/mocks.ts` | modify | mock of the new port methods, fake runner bundle |
| `server/src/adapters/github/octokit.ts` | modify | new methods, `commitFiles` fixes |
| `server/src/adapters/runner-bundle/local.ts` | create | reads `agent-runner/dist` (C-10) |
| `server/src/platform/zip.ts` | create | `inflateEntryCapped`, moved from `skills/import.ts` |
| `server/src/modules/skills/import.ts` | modify | imports and re-exports the moved function |
| `server/src/platform/{config,container}.ts`, `server/src/modules/index.ts` | modify | `agentRunnerDist`, getters, registration |
| `server/src/modules/ci/{constants,types,slug,manifest,workflow,bundle,verify,helpers,repository,service,sync,routes}.ts` | create | the module |
| `server/src/modules/reviews/repository/run.repo.ts`, `server/src/modules/pulls/routes.ts`, `server/src/platform/container.ts` | modify | AC-069 |
| `server/src/modules/pulls/{repository,service}.ts` | create | AC-069: the PR cost query, moved out of the route handler |
| `agent-runner/src/{index,main,run,manifest,context,artifact}.ts` | modify; `main.ts` create | slug, run identity, new result, safe entry |
| `agent-runner/scripts/smoke-bundle.mjs`, `agent-runner/package.json` | create; modify | bundle check |
| `.github/workflows/agent-runner.yml` | create | CI for the package |

#### Generated workflow (`workflow.ts`, pure function over the installed agents)
```yaml
name: DevDigest review
on:
  pull_request:
    types: [opened, synchronize]        # union over installed agents
permissions: {}
jobs:
  review-<slug>:
    name: DevDigest review (<slug>)
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions: { contents: read, pull-requests: write }   # read when post_as is none
    steps:
      - name: Check out the base commit
        uses: actions/checkout@<40-hex> # vX.Y.Z
        with: { ref: "${{ github.event.pull_request.base.sha }}", persist-credentials: false }
      - name: Check the setup
        id: setup
        run: # manifest and runner exist → ready=true; else ::notice:: and ready=false, exit 0
      - name: Set up Node
        if: steps.setup.outputs.ready == 'true'
        uses: actions/setup-node@<40-hex> # vX.Y.Z
        with: { node-version: 22 }
      - name: Run the DevDigest review
        if: steps.setup.outputs.ready == 'true'
        run: node .devdigest/runner/index.js
        env: { … the runner env table … }
      - name: Upload DevDigest result
        if: always() && steps.setup.outputs.ready == 'true'
        uses: actions/upload-artifact@<40-hex> # vX.Y.Z
        with: { name: "devdigest-result-<slug>-${{ github.run_attempt }}", path: "${{ runner.temp }}/devdigest-result.json", if-no-files-found: ignore, retention-days: 30 }
```
Only slugs (NFR-10) and enum values are inserted into the YAML; agent names go into the manifest through `yaml.stringify`. The SHAs are looked up by the implementer with `git ls-remote --tags https://github.com/actions/<name>`; they are not guessed here.

#### Export flow (`service.ts`)
1. Load agent (404), check `provider === 'openrouter'` (409) **before** anything touches GitHub or the disk; load the repository of the workspace by `full_name` (404).
2. Read the runner bundle: `null` → `AppError('runner_not_built', 'The CI runner is not built. Run "pnpm install && pnpm build" in agent-runner/.', 503)`.
3. Under an in-process lock per repository (single API instance): take the stored slug or derive a free one; build the file set; the workflow gets this agent plus every other installation of the repository with its stored settings and slug.
4. `workflow` given → parse with `yaml` (422 with the parser message); it replaces the generated text at the fixed path only.
5. `open_pr`: `github()`, `getDefaultBranch`, `findOpenPr('devdigest/ci')`, `commitFiles({ startFrom: openPr ? 'branch' : 'base' })`, then `openPullRequest` if there was none. If that answers 422, call `findOpenPr` once more and use its result (R-04). `files`: `zipSync` of the same map.
6. GitHub error → `ExternalServiceError` with status and GitHub's message, cut to 300 characters; nothing stored.
7. Upsert the installation (`pending`, new settings, hashes). `runner_hash`, `workflow_hash` and `workflow_version` are written to **all** installations of the repository, because the commit replaced these files for all of them.

**Outdated** (AC-095): `bundle_hash` = SHA-256 over the agent's own files (manifest, skills, memory). An installation is outdated when that hash differs from the current one, or `workflow_version` differs from the constant, or the runner is built and its hash differs. An unbuilt runner does not mark anything.

**Workflow differs** (AC-036): the default-branch file exists and its SHA-256 is not the `workflow_hash` stored for this repository (or none is stored). Normalise CRLF before hashing.

#### Sync flow (`sync.ts`)
```mermaid
flowchart TD
  A[POST /ci-runs/sync] --> B{sync running?}
  B -- yes --> C[return the same promise]
  B -- no --> D[group installations by repository]
  D --> E[per repository, sequential, own try/catch]
  E --> F[manifest on default branch? set active]
  F --> G[list newest runs, skip settled]
  G --> H[per run: check origin, list jobs of all attempts]
  H --> I{job of an installed slug}
  I -- queued or running --> J[upsert running row]
  I -- skipped --> K[ignore, remove a running row]
  I -- completed --> L[artifact, cap, unzip, schema, verify]
  L --> M[store final row in one transaction]
  M --> N[mark run settled]
```
- **Run origin (AC-062):** `path` without an `@ref` suffix equals the workflow file, `event === 'pull_request'`, `headRepo` equals the installation's repository (case-insensitive). Otherwise the run is settled and ignored.
- **Listing (NFR-04):** first sync of an installation: one page of 50. Later: pages of 50 until a page contains a settled run, at most 5 pages; jobs are read only for runs whose `<id>:<attempt>` is not settled. Stored `running` rows that left the listing are refreshed by `listWorkflowJobs`.
- **PR number:** the run's `pullNumbers`; if empty (closed or merged PR — GitHub's behaviour, not verified), the PRs of `headBranch` from `listPullsForBranch`, preferring an equal head SHA.
- **Decision for a completed job:**

| Conclusion | Artifact | Stored |
|---|---|---|
| any | present, passes `verify` | result (Assumption 5 applies) |
| any | present, wrong schema or over a cap | failed, "invalid result" |
| any | present, any identity field differs | failed, "unverified result" |
| any | expired, or `gone` on download | failed, "result unavailable" |
| `success` | none, upload step concluded `success` | failed, "result unavailable" |
| `success` | none, upload step missing or skipped | nothing; a `running` row is deleted |
| `failure`, `cancelled`, `timed_out` and other non-success | none | failed, the conclusion |
| `skipped` | — | nothing |

- **verify.ts (pure):** repository, PR number ∈ the PRs of the run, head SHA, run id, attempt, slug; severity counts add up to `findings_count` (else "invalid result").
- **Storing:** one transaction: insert `agent_runs` (`source: 'ci'`, `kind: 'review'`, `status: 'done'`, provider `openrouter`) only for a verified result, then insert or finish `ci_runs`. Conflict target = the unique key, update only `WHERE status = 'running'` (AC-065); when no row was written, the transaction rolls back so that no orphan `agent_runs` row stays.
- **Log (NFR-09):** one line per sync: repositories read, runs stored, rejected runs with reason. DB errors through `safeDbError`.

#### Runner
- `index.ts` becomes an unconditional entry (`main().then(…)`); `main` moves to `main.ts`, which tests import. This removes the `import.meta.url` comparison instead of repairing it.
- `main` checks `OPENROUTER_API_KEY` first and fails naming it (AC-047).
- `findManifestPath(dir, deps, slug?)`: with `DEVDIGEST_AGENT_SLUG` (validated by `/^[a-z0-9-]+$/`) it returns `agents/<slug>.yaml`; without it, today's single-manifest rule stays.
- `context.ts` adds `headSha`, `runId`, `runAttempt`; missing values fail before the model call.
- `artifact.ts` fills the new contract. Verdict: gate triggered → `request_changes`; no findings → `approve`; else `comment`. `duration_ms`, tokens and cost come from the engine outcome.
- EC-10 needs no new code: with an empty diff `reviewPullRequest` still makes one small model call (`reviewer-core/src/review/run.ts:120-178` has no empty-diff exit), and grounding drops every finding because no line exists (inferred). A short-circuit would need a synthetic review, which `run.ts:26-33` forbids. A test pins this.

### Frontend

#### Affected files
| File | Change | Reason |
|---|---|---|
| `client/src/vendor/shared/contracts/eval-ci.ts` | modify | mirror |
| `client/src/lib/hooks/ci.ts`, `client/src/lib/hooks/index.ts` | create; modify | hooks |
| `client/messages/en/ci.json`, `client/messages/en/agents.json` | modify | all texts, tab label `editor.tabs.ci` |
| `client/src/vendor/ui/nav.ts` | modify | group GLOBAL, item `ci-runs`, icon `Workflow` or the nearest existing one |
| `client/package.json`, `client/pnpm-lock.yaml` | via `pnpm add yaml` | client-side YAML check |
| `client/src/components/ci-runs-table/{CiRunsTable.tsx,index.ts,helpers.ts,styles.ts}` | create | used by two routes |
| `client/src/app/ci-runs/page.tsx`, `client/src/app/ci-runs/_components/CiRunsView/*` | create | the page |
| `client/src/app/agents/[id]/page.tsx` | modify | `VALID_TABS` (line 15) |
| `client/src/vendor/shared/adapters.ts` | modify | port mirror |
| `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts}` | modify | tab |
| `…/AgentEditor/_components/CiTab/*` with `_components/{InstallationRow,UpdateCiDialog}/*` | create | the tab |
| `…/AgentEditor/_components/CiTab/_components/ExportWizard/*` with `_components/{TargetStep,PreviewStep,ConfigureStep,InstallStep}/*` | create | the wizard |

#### Hooks and query keys (`lib/hooks/ci.ts`)
- `useCiInstallations(agentId)` → `["ci-installations", agentId]`; `useCiRuns(filters)` → `["ci-runs", filters]`.
- `useCiPreview(agentId, input, enabled)` → `["ci-preview", agentId, input]`, `retry: false`, `staleTime: 0`.
- `useExportToCi(agentId)` invalidates `ci-installations`.
- `useCiSync()`: a query `["ci-sync"]` that posts, `refetchInterval: 60_000`, no refetch in a hidden tab; when it settles, invalidate `ci-runs` and `ci-installations`. `refetch()` is Refresh.

#### UI
- **Wizard:** `FocusModal` + `ExportWizardSteps` + the text "Step N of 4: <name>" (states are colour only in the vendor component). State in `ExportWizard`: repository, events, publishing option, edited workflow text. `closeRequest` asks for confirmation when an edit exists and nothing is installed.
- **Preview:** file list left, content right; only the workflow is a `Textarea`; runner by size; memory note; loading, error + Retry; replacement warning when `workflow_differs === true`, a softer note when `null`.
- **Install:** two radio options (PR / zip), secret note, setup-docs link, progress, GitHub error text, PR link.
- **CI tab:** heading, chip "Active in N repos", "Update CI config", "Add to CI", rows, dashed "Add repository", "Fail CI on" select, empty state. States and "Outdated" as text badges.
- **CI Runs:** filters period (7 days default, 30 days, all), agent, repository, status; table; banner that names failed repositories; empty state linking to `/agents`.
- `github_url` and `pr_url` are rendered as links only when they start with `https://github.com/`.

## Tasks

`[P]` = may run in parallel with its neighbours. The streams below fix who owns which file.

**Phase 1 — foundations (stream F, one implementer, in order)**

Before T-001: do the steps of "Handoff → Environment". Dependencies are not installed in this worktree. Run `pnpm install --frozen-lockfile` in `server/`, `client/`, `agent-runner/` and `npm ci` in `reviewer-core/`, `e2e/`; create `server/.env` and `client/.env` with the values from Constraints; then record the baseline of T-004.

1. **T-001** [shared] CI contracts and the client mirror.
   - Files: `server/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/contracts/eval-ci.ts` (CI block only)
   - Covers: AC-002, AC-012, AC-030, AC-064
   - Check: `pnpm typecheck` in `server/` and `client/` and `npm run typecheck` in `reviewer-core/` exit 0. `agent-runner` is expected to fail until T-007.
2. **T-002** [shared] Schema, row types, migration.
   - Files: `server/src/db/schema/ci.ts`, `server/src/db/rows.ts`, generated `server/src/db/migrations/*`
   - Depends on: T-001. Covers: AC-032, AC-061, AC-065, EC-08
   - Check: `pnpm db:generate` creates one new migration that touches only `ci_installations` and `ci_runs`; after `runMigrations` on `devdigest_ci`, `information_schema.columns` lists the new columns.
3. **T-003** [shared] Port and mock; the module's own ports.
   - Files: `server/src/vendor/shared/adapters.ts`, `server/src/adapters/mocks.ts`, `server/src/modules/ci/types.ts` (`RunnerBundleSource`, deps types), `server/src/modules/ci/constants.ts`
   - Mirror the port change into `client/src/vendor/shared/adapters.ts` (types only; no client code uses it).
   - Depends on: T-001. Covers: AC-024, AC-036, AC-060
   - Check: the only typecheck errors in `server/` are the missing methods of `OctokitGitHubClient` (fixed by T-006).
4. **T-004** [shared] Regression check of the foundations against the baseline recorded before T-001: `pnpm exec vitest run --exclude '**/*.it.test.ts'` in `server/`, `pnpm test` in `client/`.
   - Files: none. Depends on: T-001–T-003
   - Check: no failure that was not in the baseline.
5. **T-005** [frontend] Client foundation: hooks, all messages, nav item, `yaml` dependency.
   - Files: `client/src/lib/hooks/ci.ts`, `client/src/lib/hooks/index.ts`, `client/messages/en/ci.json`, `client/messages/en/agents.json`, `client/src/vendor/ui/nav.ts`, `client/package.json`, `client/pnpm-lock.yaml`
   - Remove the wrong texts named in Context and the unused `publishDialog`.
   - Covers: AC-014, AC-080, AC-084, AC-085, AC-100, NFR-08
   - Check: `pnpm typecheck` in `client/` exits 0; a grep for "GitHub App" in `ci.json` finds nothing.

**Phase 2 — implementation (streams A–D in parallel)**

6. **T-006** [backend] [P] GitHub adapter (stream A).
   - Files: `server/src/adapters/github/octokit.ts`
   - `commitFiles`: `startFrom`; only a 404 from `getRef` means "missing"; `force` only when starting from the base; the final ref update is outside the retry; timeout 120 s for the commit. New read methods with `withRetry` + timeout. `downloadArtifact`: declared size is not trusted; request with `redirect: 'manual'`, require an `https:` location, fetch it **without** the Authorization header, count bytes while streaming, 404/410 → `gone`.
   - Covers: AC-021, AC-023, AC-024, AC-033, AC-036, AC-060, NFR-01, NFR-03
   - Check: `pnpm typecheck` in `server/` exits 0.
7. **T-007** [backend] [P] Runner: slug, identity, result, secret check, entry (stream B).
   - Files: `agent-runner/src/{index,main,run,manifest,context,artifact}.ts`; fixtures in `agent-runner/src/run.test.ts` only as far as the new required env needs it
   - Covers: AC-047, AC-050, AC-052–AC-055, AC-057, AC-058, EC-03, EC-10, NFR-01
   - Check: `pnpm typecheck` and `pnpm test` in `agent-runner/` exit 0 (`npm ci` in `reviewer-core/` first).
8. **T-008** [backend] Execute the built bundle for real (stream B).
   - Files: `agent-runner/scripts/smoke-bundle.mjs`, `agent-runner/package.json` (script `smoke`), `.github/workflows/agent-runner.yml`
   - Depends on: T-007. The script builds nothing; it requires `dist/index.js`. It creates temporary directories with **no** `package.json`, with `{"type":"module"}` and with `{"type":"commonjs"}` at the root, copies `dist/index.js` and the runner `package.json` to `.devdigest/runner/`, sets that directory as cwd and executes literally `node .devdigest/runner/index.js`. Each run asserts:
     a. without `OPENROUTER_API_KEY`: exit code ≠ 0 **and** the output names `OPENROUTER_API_KEY`;
     b. with a dummy key and a slug without a manifest: exit code ≠ 0 and the output names that manifest path.
     An exit code 0 or empty output is a failure ("exited without doing anything"). It also asserts that `dist/` holds no other `.js` chunk and that the runner `package.json` type matches the emitted format.
   - Linux semantics: run the same script in `docker run --rm -v <worktree>/agent-runner:/w -w /w node:22 node scripts/smoke-bundle.mjs`, and in the new workflow on `ubuntu-latest`. The workflow runs typecheck, test, build and smoke; `paths:` are `agent-runner/**`, `reviewer-core/**`, `server/src/vendor/shared/**` and itself; it installs `reviewer-core` with npm first.
   - Covers: AC-041, AC-047
   - Check: `pnpm build && pnpm smoke` exits 0 on Windows and in the container; with the old guard restored locally the result is recorded in the task report (proof that the check can fail, or that the old guard worked).
9. **T-009** [backend] [P] Runner bundle source, config, zip helper (stream C).
   - Files: `server/src/adapters/runner-bundle/local.ts`, `server/src/platform/config.ts` (`agentRunnerDist`, optional env `AGENT_RUNNER_DIST`, default resolved from the file location, not from cwd), `server/src/platform/zip.ts`, `server/src/modules/skills/import.ts`
   - The source returns `{ script, packageJson, size, hash } | null`; without `dist/package.json` it returns `{"type":"commonjs"}`.
   - Covers: AC-019
   - Check: the existing skill import tests pass unchanged.
10. **T-010** [backend] Pure domain functions (stream C).
    - Files: `server/src/modules/ci/{slug,manifest,workflow,bundle,verify}.ts`
    - Depends on: T-009 (`zip.ts`). Covers: AC-007–AC-009, AC-026, AC-027, AC-040–AC-046, AC-048, AC-050, AC-051, AC-053, AC-056, AC-057, AC-063, AC-064, AC-095, EC-01, EC-02, EC-04, EC-09, NFR-02, NFR-03, NFR-10
    - Check: no import of `db/*`, `container` or `adapters/*`; the generated workflow parses with `yaml`; the SHAs are the output of `git ls-remote`.
11. **T-011** [backend] Repository (stream C).
    - Files: `server/src/modules/ci/repository.ts`, `server/src/modules/ci/helpers.ts` (row → DTO)
    - Includes the read of repository-scoped `memory` rows (Assumption 10).
    - Covers: AC-010 (file content), AC-027, AC-032, AC-061, AC-065, AC-081, AC-083, AC-090
    - Check: all queries are workspace-scoped; a slug unique violation is retried once by the service.
12. **T-012** [backend] Preview and export service (stream C).
    - Files: `server/src/modules/ci/service.ts`
    - Depends on: T-010, T-011. Covers: AC-006, AC-008, AC-017, AC-019, AC-021–AC-027, AC-031–AC-033, AC-036, AC-051, AC-056, AC-095, AC-097, EC-05, EC-07, EC-14, NFR-01
    - Check: the class takes a deps object; `github` is lazy; the provider check is the first statement after loading the agent.
13. **T-013** [backend] Sync service (stream C).
    - Files: `server/src/modules/ci/sync.ts`
    - Depends on: T-010, T-011. Covers: AC-060–AC-068, AC-070–AC-072, EC-05, EC-06, EC-08, EC-11–EC-13, NFR-01, NFR-03, NFR-04, NFR-09
    - Check: no `Promise.all` over repositories or runs (secondary rate limits); a throw in one repository is caught per repository.
14. **T-014** [backend] Routes and wiring (stream C).
    - Files: `server/src/modules/ci/routes.ts`, `server/src/modules/index.ts`, `server/src/platform/container.ts` (`runnerBundle` with an override, `ciService`, `ciSyncService`)
    - Depends on: T-012, T-013. Covers: AC-006, AC-083, NFR-05
    - Check: the four greps of the `onion-architecture` skill show no new hit; typecheck and unit suite exit 0.
15. **T-015** [backend] [P] Exclude CI runs from PR screens (stream A).
    - Files: `server/src/modules/reviews/repository/run.repo.ts` (`eq(t.agentRuns.source, 'local')` in `activeRunsForPull` and `listRunsForPull`), `server/src/modules/pulls/{repository,service}.ts` (the PR cost query moves here from `routes.ts`, with the same condition), `server/src/modules/pulls/routes.ts` (calls `container.pullsService.costByPr`), `server/src/platform/container.ts` (getter)
    - Covers: AC-069
    - Check: three added conditions; the cost query is no longer in the route handler; its result is otherwise unchanged.
16. **T-016** [frontend] [P] Export wizard (stream D2).
    - Files: `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard/**`
    - Depends on: T-005. Props: `agent`, `installations`, `onClose`. The docs link is a constant in the wizard's `constants.ts`; build it from `git remote get-url origin` and the file `docs/export-to-ci.md` on `main`.
    - Covers: AC-001–AC-005, AC-007–AC-018, AC-020, AC-028–AC-031, AC-034–AC-037, NFR-06, NFR-08
    - Check: `pnpm typecheck` in `client/` exits 0; no component is longer than about 200 lines.
17. **T-017** [frontend] [P] CI Runs table and page (stream D1).
    - Files: `client/src/components/ci-runs-table/**`, `client/src/app/ci-runs/**`
    - Depends on: T-005. Covers: AC-068, AC-080–AC-088, AC-092, NFR-06, NFR-08
    - Check: `pnpm typecheck` exits 0; `/ci-runs` renders with an empty database.
18. **T-018** [frontend] CI tab and update dialog (stream D2).
    - Files: `client/src/app/agents/[id]/page.tsx` (add `"ci"` to `VALID_TABS`, line 15; without it `?tab=ci` is rejected), `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts}`, `…/_components/CiTab/{CiTab.tsx,index.ts,styles.ts,helpers.ts}`, `…/CiTab/_components/{InstallationRow,UpdateCiDialog}/**`
    - Depends on: T-016 and the `CiRunsTable` props from T-017 (agree on `{ runs, showAgent?, showRepo? }`). The update posts `export-ci` per selected installation, one after another, with stored settings.
    - Covers: AC-001, AC-090–AC-100, EC-14, NFR-06, NFR-08
    - Check: `pnpm typecheck` in `client/` exits 0; `?tab=ci` opens the tab.
19. **T-019** [backend] Integration checkpoint (coordinator).
    - Files: none
    - Depends on: T-006–T-018
    - Check: typecheck and existing suites of `server/`, `client/`, `agent-runner/`, `reviewer-core/` exit 0; with a built runner, `POST /agents/<id>/ci/preview` on port 13201 answers 200 with all files.

**Phase 3 — tests (separate implementers, disjoint files)**

20. **T-020** [backend] [P] Server unit tests (stream T1).
    - Files: `server/test/{ci-contracts,ci-bundle,ci-workflow,ci-verify,github-adapter-ci}.test.ts`
    - Check: `pnpm exec vitest run --exclude '**/*.it.test.ts'` exits 0.
21. **T-021** [backend] [P] Server integration tests (stream T2).
    - Files: `server/test/{ci-export,ci-sync,ci-source-filter}.it.test.ts`, `server/test/helpers/ci.ts`
    - Check: `pnpm exec vitest run ci-` exits 0 with Docker running.
22. **T-022** [backend] [P] Runner tests (stream T1).
    - Files: `agent-runner/src/{main,manifest,run}.test.ts`
    - Check: `pnpm test` in `agent-runner/` exits 0.
23. **T-023** [frontend] [P] Client tests (stream T3).
    - Files: `ExportWizard.test.tsx`, `CiTab.test.tsx`, `UpdateCiDialog.test.tsx`, `CiRunsTable.test.tsx`, `CiRunsView.test.tsx` next to their sources; `client/src/components/app-shell/helpers.test.ts`
    - Check: `pnpm test` in `client/` exits 0.
24. **T-024** [frontend] [P] Browser flow (stream T3).
    - Files: `e2e/flows/15-ci.flow.json` (the number may collide, see Overlap)
    - Depends on: T-019. Check: `./scripts/e2e.sh` with the variables from Constraints passes, including the old flows.

**Phase 4 — documents, review, demo**

25. **T-025** [shared] [P] Documents (stream E).
    - Files: `docs/export-to-ci.md` (create), `server/README.md`, `server/specs/ci.md` (create, as-built), `client/specs/pages.md`, `agent-runner/README.md`, `agent-runner/CLAUDE.md`, root `CLAUDE.md` (map row, commands), `TESTING.md`
    - `docs/export-to-ci.md` covers: PAT permissions; building the runner; enabling Actions in a fork; adding the secret; merging the setup PR; making `DevDigest review (<slug>)` required (after the first run, so that GitHub offers the name); what is not blocked (fork PRs, Dependabot, PRs opened before the setup merge until their next push — behaviour of `base.sha` not verified, confirm in T-027); the limits of NFR-07 with CODEOWNERS advice; shared events.
    - Covers: AC-037, EC-01–EC-03, EC-15, NFR-07
    - Check: every step was followed once in T-027.
26. **T-026** [shared] Review: architecture, security (workflow text, artifact path, logs), plan verification.
    - Files: none; fixes go to the owner stream
    - Check: no open critical finding; `pr-self-review` before any push.
27. **T-027** [shared] Manual end-to-end verification of the demo flow. **USER** = only the user can do it.
    - Files: none (notes for T-025)
    1. Build: `pnpm install && pnpm build && pnpm smoke` in `agent-runner/`. Start API on 13201 and web on 13200 with the `devdigest_ci` database; check that the new columns exist.
    2. **USER** Fork the demo repository on GitHub and enable Actions in the fork (Actions tab).
    3. **USER** Enter a PAT with the permissions from Constraints in Settings → API Keys.
    4. Import the fork. Create or pick an OpenRouter agent with one skill and "Fail CI on" = critical.
    5. Run the wizard: Preview lists 6 or more files, the runner by size; edit nothing; install as a PR. Confirm the PR title, the single commit and the base branch of the **fork** (not the upstream).
    6. **USER** Review the setup PR: permissions block, pinned SHAs, base checkout. Its own check is green with the notice (AC-046).
    7. **USER** Add the Actions secret `OPENROUTER_API_KEY`. **USER** Merge the setup PR.
    8. Wait for a sync: the installation becomes Active.
    9. **USER** Open a test PR inside the fork with an obvious critical problem (a hard-coded fake key, not a real one). Expect: failed job, posted review with grounded findings, uploaded artifact.
    10. **USER** Make the check `DevDigest review (<slug>)` required (ruleset or branch protection). Expect: merge blocked. Note: private repositories on a free plan may not offer this.
    11. CI Runs within 60 s: repository, PR, SHA, verdict `request_changes`, counts, cost, duration, working job link. The PR page history and cost did not change.
    12. **USER** Push a fix. Expect: second run, green check, merge possible, second row.
    13. **USER** Re-run the job on GitHub. Expect: a new row with attempt 2 and the old row unchanged (EC-06); this also proves the artifact name choice.
    14. Change the prompt: "Outdated" appears; "Update CI config" opens a new PR; **USER** close it without merging and export again: the branch starts from the current default branch.
    15. Zip: download, compare the paths with the PR.
    16. Negative: **USER** remove the secret and push: the job fails and names it; CI Runs shows `failed`.
    - Check: each step has a recorded result; differences go back to the owner stream.
28. **T-028** [shared] Wrap-up: insights (`server/`, `client/`, root, `agent-runner/insights`), spec status by its author.
    - Check: `engineering-insights` wrap-up done.

### Task streams for parallel implementers

| Stream | Tasks | Owns exclusively | Starts after |
|---|---|---|---|
| **F** foundations | T-001 → T-005 | `vendor/shared` (both), `db/**`, `adapters/mocks.ts`, `modules/ci/{types,constants}.ts`, client hooks, messages, nav, `client/package.json` | — |
| **A** GitHub + PR filters | T-006, T-015 | `adapters/github/**`, `reviews/repository/run.repo.ts`, `modules/pulls/**` | T-003 |
| **B** runner | T-007 → T-008 | `agent-runner/**` except docs, `.github/workflows/agent-runner.yml` | T-001 |
| **C** server module | T-009 → T-014 | `modules/ci/**` (rest), `adapters/runner-bundle/**`, `platform/{config,container,zip}.ts`, `modules/index.ts`, `modules/skills/import.ts` | T-003 |
| **D1** CI Runs | T-017 | `components/ci-runs-table/**`, `app/ci-runs/**` | T-005 |
| **D2** wizard + tab | T-016 → T-018 | `app/agents/[id]/page.tsx`, `app/agents/[id]/_components/AgentEditor/**` | T-005 (T-018 also needs T-017) |
| **T1 / T2 / T3** tests | T-020 + T-022 / T-021 / T-023 + T-024 | the test files named in the tasks | T-019 |
| **E** documents | T-025 | the documents named in the task | T-019 |

If C is too long for one run, split it after T-011: C1 = T-012, C2 = T-013, then T-014 by either. A stream that needs a change in another stream's file reports it to the coordinator. No stream runs `pnpm install` for a new package except F. Do not commit or push without the user's explicit request: none has been given. Never `git stash`.

## Overlap with the multi-agent-review branch

| Kind | File | Change here | On merge |
|---|---|---|---|
| Schema | `server/src/db/schema/ci.ts` | both CI tables | unlikely conflict |
| Row types | `server/src/db/rows.ts` | two types added | keep both |
| Migration | `server/src/db/migrations/0022_*.sql`, `meta/_journal.json`, `meta/0022_snapshot.json` | generated | the branch that merges second deletes **its own unmerged** migration, takes the merged files, runs `pnpm db:generate` again |
| Contract | `server/src/vendor/shared/contracts/eval-ci.ts` + client mirror | CI block | the other branch should not need it |
| Port | `server/src/vendor/shared/adapters.ts` (`GitHubClient`, `CommitFilesPayload`) + client mirror | new methods | any other `GitHubClient` implementation or fake must add them |
| Adapter + mock | `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts` | additions; `commitFiles` | keep both |
| Shared query | `server/src/modules/reviews/repository/run.repo.ts` | `source = 'local'` in two queries | likely conflict: a multi-agent rewrite of these queries must keep the condition; T-021 `ci-source-filter.it.test.ts` catches a loss |
| Shared query | `server/src/modules/pulls/{repository,service,routes}.ts` | cost query moved to the repository, one condition added | same; a change to the old inline query goes into `PullsRepository.localRunCosts` |
| Composition | `server/src/platform/{container,config}.ts`, `server/src/modules/index.ts` | getters, one entry | keep both |
| Nav | `client/src/vendor/ui/nav.ts` | new group GLOBAL | likely conflict: the design puts Multi-Agent Review in the same group; keep one group with both items |
| Nav test | `client/src/components/app-shell/helpers.test.ts` | one case | keep both |
| Messages | `client/messages/en/ci.json`, `client/messages/en/agents.json` | rewrite; one tab label | `ci.json` only here |
| Hooks | `client/src/lib/hooks/index.ts` | one re-export | keep both |
| Agent editor | `client/src/app/agents/[id]/page.tsx`, `AgentEditor.tsx`, `constants.ts` | one tab | keep both |
| Lockfile | `client/pnpm-lock.yaml` | `yaml` | regenerate with pnpm 10 |
| E2E | `e2e/flows/15-ci.flow.json` | next free number | the second branch renumbers |
| Docs | root `CLAUDE.md`, `TESTING.md`, `client/specs/pages.md`, `server/README.md` | rows added | keep both |

Not changed: `server/src/modules/reviews/run-executor.ts`, `server/src/db/schema/runs.ts` (including `multi_agent_runs`), the multi-agent service, the PR feed components, `shell.json`. Shared machine resources (Postgres container, ports) are separated by the values in Constraints; never recreate the shared Postgres container.

## Test plan

### Backend
- **server-unit:** the pure functions carry most of the risk. `ci-workflow.test.ts` parses the YAML and checks structure, not a snapshot; the guard script is executed with `sh` where available, else checked by text. `ci-verify.test.ts`: one mutation per identity field; oversized entry; not a zip; wrong file name. `ci-bundle.test.ts`: slugs, collisions, skill namespacing, hash stability. `github-adapter-ci.test.ts`: a fake `octokit`/`fetch`; the edge that matters is "branch exists, PR closed" and "403 from `getRef` is an error, not a missing branch"; the redirect request carries no Authorization header.
- **server-integration:** happy path export → sync → `GET /ci-runs`; edges: AC-065 twice, AC-071, forged result, deleted agent. Real Postgres, `MockGitHubClient`, fake bundle source.
- **runner:** hermetic, as today. The bundle itself is checked by the smoke script, not by vitest.

### Frontend
- React Testing Library with mocked `fetch` per hook URL. Wizard: one happy path through all four steps, then one test per condition. The edge that matters is AC-016 in both answers.

### e2e
- One flow without GitHub: sidebar → CI Runs empty state → agents → CI tab empty state → wizard step Target → Escape.

Not worth a test: styles, message texts, the documents (T-027 follows them), real GitHub calls (T-027).

## Risks

| ID | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R-01 | The bundle exits 0 without running (`agent-runner/src/index.ts:65`), so every PR looks approved | medium / critical | unconditional entry (T-007), executed check on Windows, in a Linux container and in CI (T-008); a success without a result is visible as "result unavailable" when the upload step ran |
| R-02 | Node reads the bundle with the wrong module type in the target repository | medium / high | own `package.json` beside the runner; three root variants in the smoke check |
| R-03 | A skipped job counts as a passed required check | certain / high | no per-job event filter; fork PRs documented |
| R-04 | Retried or timed-out GitHub writes: a repeated `openPullRequest` gets 422 although the PR exists; a repeated ref update adds a duplicate commit; a timed-out commit may still land | low / medium | ref update outside the retry, 422 → look the PR up, 120 s for the commit; a landed commit without an installation is overwritten by the next export (starts from the base or adds to the PR) |
| R-05 | The PAT has no Workflows permission | high / medium | GitHub's reason in the error, permissions in the document |
| R-06 | The PR changes between the event and the diff request: the diff is newer than `head_sha` | low / low | accepted; the newer push starts its own run |
| R-07 | Someone with write access edits the workflow in a PR (key theft, forged result with correct ids) | low / high | known limit NFR-07; document with CODEOWNERS |
| R-08 | GitHub leaves `pull_requests` of a run empty for closed PRs | medium / medium | fallback by head branch |
| R-09 | Rate limits with many runs | low / medium | sequential calls, settled runs, 60 s interval, single flight |
| R-10 | The runner file is large; the tree request or the preview gets slow | low / low | the preview sends size only; T-027 step 5 proves the commit. If GitHub rejects inline content, create a blob for this file |
| R-11 | Manual workflow edits are lost on an update or on another agent's export | medium / medium | AC-036 warning in the wizard; the update dialog states that the workflow is regenerated |
| R-12 | Old skill files stay in the target repository after a skill is removed | certain / low | harmless: the manifest does not name them |
| R-13 | Migration number collision | high / low | Overlap table |

## Deviations
| Convention | Where | Why it is broken |
|------------|-------|------------------|
| Spec term "Runner" = one file | `.devdigest/runner/package.json` | Assumption 1; listed in the preview, stays under `.devdigest/` (NFR-10) |
| C-01 "workflow-differs flag" is a boolean | `CiPreview.workflow_differs` is nullable | the zip path must work without a GitHub token |
| Test suites named after a module | `server/test/github-adapter-ci.test.ts` | area = adapter; allowed by the naming rule "module, adapter or platform piece" |
| A POST inside a TanStack query | `useCiSync` | gives the interval, hidden-tab pause and de-duplication for free; the request is idempotent |
