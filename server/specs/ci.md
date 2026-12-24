# Spec — Export to CI

As built: preview, export, installations and the result sync. Product intent and acceptance criteria: [../../specs/export-to-ci.md](../../specs/export-to-ci.md); user guide: [../../docs/export-to-ci.md](../../docs/export-to-ci.md). Refs are `server/src/…`; module `modules/ci`, contracts in `vendor/shared/contracts/eval-ci.ts`.

## Routes (`modules/ci/routes.ts`)

| Route | Behaviour |
|-------|-----------|
| `POST /agents/:id/ci/preview` | files an export would create; stores nothing; works without a GitHub token (`workflow_differs: null`) |
| `POST /agents/:id/export-ci` | `open_pr`: one commit on `devdigest/ci` + setup PR; `files`: the same files as `zip_base64` |
| `GET /agents/:id/ci-installations` | where the agent is installed, with `outdated` and the last run |
| `GET /ci-runs` | stored runs, newest first, at most 500; filters `days`, `agent_id`, `repo`, `status`, `installation_id` |
| `POST /ci-runs/sync` | read new results from GitHub; takes no body |

Errors: 404 agent or repository · 409 provider is not OpenRouter (checked before the disk and GitHub) · 422 invalid YAML or a `base` other than the default branch · 502 GitHub refused, with its reason · 503 `runner_not_built` · 500 `config_error` without a token.

## Bundle (`bundle.ts`, `manifest.ts`, `workflow.ts`, `slug.ts`)

- **CI-1** Files: `.devdigest/agents/<slug>.yaml`, `.devdigest/skills/<slug>--<skill>.md`, `.devdigest/memory.jsonl`, `.devdigest/runner/{index.js,package.json}`, `.github/workflows/devdigest-review.yml`. The runner's own `package.json` pins its module type; otherwise the target's root `package.json` would decide it.
- **CI-2** A slug is `[a-z0-9-]{1,64}` without `--`, distinct per repository, and kept when the agent is renamed: the manifest path and the check name `DevDigest review (<slug>)` depend on it.
- **CI-3** Skill files hold the text of `renderSkillsForPrompt` (`platform/skill-prompt.ts`), the one a studio review sends.
- **CI-4** One workflow per repository with a job per installed agent; every export rewrites it with the stored settings of the others. `on.pull_request.types` is the union of all agents' events: a per-job filter would leave a *skipped* check, which GitHub counts as success. `on.pull_request.branches` holds only the default branch: otherwise a PR could earn a green check ("not set up yet") on a base without DevDigest files and keep it after moving to the default branch, because a retarget starts no run.
- **CI-5** The workflow is a text template so that the pinned SHAs keep their version comments. Only slugs, enum values and the escaped default branch are inserted. Changing the text means bumping `WORKFLOW_VERSION`, which marks older installations outdated.

## Export (`service.ts`)

- **CI-6** Exports to one repository run one after another (in-process lock, so one API instance).
- **CI-7** With an open setup PR the commit goes on top of the branch; without one the branch is rebuilt from the default branch (`startFrom`). The ref update is outside the retry.
- **CI-8** Nothing is stored when GitHub fails. A success upserts one row per agent and repository, `pending`; `runner_hash`, `workflow_hash` and `workflow_version` go to every row of the repository.
- **CI-9** Outdated = other `bundle_hash`, older `workflow_version` or another built runner. It compares with the last *export*, not with what the default branch runs.

## Sync (`sync.ts`, `verify.ts`)

- **CI-10** One sync at a time per workspace; a parallel request gets the running one's outcome. Repositories are read one after another, each with its own error.
- **CI-11** A run counts only if its workflow path, event `pull_request` and head repository match. Finished runs go to `ci_installations.settled_runs` (newest 300) and are not read again. The first sync reads one page of 50 runs; later ones page (at most 5) until they meet a settled run.
- **CI-12** A result is untrusted: 1 MB zip and 64 KB file caps while streaming, the `CiResultArtifact` schema, then repository, PR, head SHA, run, attempt and slug against GitHub's data.

| Job | Artifact | Stored |
|-----|----------|--------|
| success, or failure with verdict `request_changes` | valid | `succeeded` / `no_findings` + one `agent_runs` row (`source = 'ci'`) |
| not success, other verdict | valid | `failed`, the job's conclusion |
| any | bad schema or too large / wrong identity | `failed`, `invalid result` / `unverified result` |
| any | expired or gone | `failed`, `result unavailable` |
| success | none, upload step succeeded | `failed`, `result unavailable` |
| success | none, no upload step (setup PR) | nothing |
| not success | none | `failed`, the job's conclusion |
| skipped, or carried over unchanged into a new attempt | – | nothing |

- **CI-13** `ci_runs` is unique per repository, run, attempt and slug. Only a `running` row is ever updated; the `agent_runs` insert is in the same transaction and rolls back when no run was written.
- **CI-14** `running` lives only in `ci_runs`, so the boot reaper does not touch it. When an agent is deleted, its `running` rows become `failed`, `agent deleted`.
- **CI-15** PR run history, active runs and the PR cost read `source = 'local'` only (`reviews/repository/run.repo.ts`, `pulls/repository.ts`).
