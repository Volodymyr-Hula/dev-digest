# Export an agent to GitHub Actions

Export to CI puts a DevDigest review agent into a repository, so it reviews pull requests in GitHub Actions. You start it on the agent's **CI** tab with **Add to CI** (or **Add repository**).

You need:

- the target repository imported in DevDigest;
- an agent that uses OpenRouter, and an OpenRouter API key for CI;
- a GitHub token in **Settings → API Keys** (see below);
- the runner built once (see below).

GitHub Actions is the only supported CI system.

## GitHub token permissions

| Permission | Access |
|---|---|
| Contents | Write |
| Pull requests | Write |
| Workflows | Write (the export adds a workflow file; GitHub rejects the commit without it) |
| Actions | Read (to read the results) |

The token is needed to open the setup PR and to fill **CI Runs**. The zip path does not need it for the export itself.

## Build the runner

The runner is the script that does the review in CI. The export copies it from your DevDigest checkout, so build it first:

```bash
cd reviewer-core && npm ci
cd ../agent-runner && pnpm install && pnpm build
```

You do not need to restart the API afterwards. After you update DevDigest, build again. If the runner changed, installations show **Outdated**.

## What an export adds

| File | What it is |
|---|---|
| `.github/workflows/devdigest-review.yml` | The workflow, with one job per installed agent |
| `.devdigest/agents/<slug>.yaml` | The agent's settings and prompt |
| `.devdigest/skills/<slug>--<skill>.md` | One file per enabled skill (none if the agent has no skills) |
| `.devdigest/memory.jsonl` | Repository memory. **CI reviews do not use it yet** |
| `.devdigest/runner/index.js` | The runner |
| `.devdigest/runner/package.json` | Tells Node how to load the runner |

The prompt and skill text become part of the repository. Anyone who can read the repository can read them.

## Set it up

1. **If the repository is a fork, enable Actions.** Open its **Actions** tab. GitHub keeps Actions off in a new fork until you do.
2. **Export.** In the wizard, choose the repository, check the files, and pick the events and how to post results (**GitHub review**, **PR comment** or **None (exit code only)**). Then choose **Open a PR with these files**.
3. **Add the secret** `OPENROUTER_API_KEY` in the repository, under **Settings → Secrets and variables → Actions**. DevDigest never asks for its value.
4. **Review and merge the setup PR** (“Add DevDigest CI review”). Its own check is green with a notice and does not review anything: the agent is not on the base branch yet.
5. **Make the check required**, if it should block merging. In the repository's ruleset or branch protection, require `DevDigest review (<slug>)`. GitHub offers the name after the check has run once. Do this after the merge.

The installation shows **Pending** until DevDigest finds the agent file on the default branch. Then it shows **Active**.

### The zip path

Choose **Copy files as a zip** if you do not want DevDigest to open a PR. Commit all the files, including the hidden `.github` and `.devdigest` folders, to the default branch. Steps 1, 3 and 5 are the same. The workflow skips the review until the agent file and the runner are on the base branch of a PR.

## Blocking a merge

The agent's **Fail CI on** setting decides when the job fails: **Never**, **Critical**, **Warning and above** or **Any finding**. A failed job blocks a merge only if the check is required.

The check is also green, without a review, while the agent is not yet on the base branch (the setup PR, or a PR that adds another agent).

## Reading CI Runs

The **CI Runs** page and the agent's **CI** tab show the results. An open page reads GitHub every 60 seconds; **Refresh** reads it now. CI runs are not part of a PR's run history or cost in the studio.

**Status** says whether the review ran. **Verdict** says what it decided.

| Status | Meaning |
|---|---|
| Running | The job is queued or in progress |
| Succeeded | The review completed and has findings |
| No findings | The review completed with nothing to report |
| Failed | There is no result DevDigest can trust. The reason is shown under the status |

| Verdict | Meaning |
|---|---|
| Changes requested | A finding reached the **Fail CI on** level |
| Commented | There are findings, all below that level |
| Approved | No findings |

A **blocked PR has status Succeeded and verdict Changes requested**. The job is red on GitHub, but the review itself worked.

## Updating an agent

When the agent, its skills or the runner change after an export, the installation shows **Outdated**. Choose **Update CI config** and select the repositories. DevDigest opens a setup PR, or adds a commit to the open one, with the same events and posting option.

- **Merge that PR.** Until then CI reviews with the old files.
- The installation goes back to **Pending**. The old agent file is still on the default branch, so it can return to **Active** before you merge.
- The workflow is generated again, so **your manual edits to it are replaced**.
- If you edit the workflow in the wizard, keep the result upload step. Without it DevDigest gets no result.

### Several agents in one repository

All agents share one workflow. It runs on **the events of all of them**: if one agent reviews on `synchronize`, every agent does.

If you close an agent's setup PR without merging and then export a second agent, the workflow still has a job for the first one. That job stays green with the “not on the base branch” notice, and the agent stays **Pending**. Export it again to add its files.

Deleting an agent in DevDigest does not remove it from the repository. Its job keeps running until the next export to that repository, and DevDigest ignores its results.

## What is not reviewed or blocked

| Case | What happens |
|---|---|
| PR from a fork of the repository | The job is skipped. **GitHub reports a skipped required check as success, so the PR is not blocked.** |
| Dependabot PR | The job gets no Actions secret and fails, naming `OPENROUTER_API_KEY` |
| PR into another branch than the default one | The workflow does not run. If the PR is later moved to the default branch, a required check stays missing, so the merge is blocked until the next push. This stops a PR from bringing a green check from a branch without DevDigest |
| PR opened before the setup PR was merged | Expected: no review until its next push. **This has not been verified yet** |
| Changes under `.devdigest/` or `.github/workflows/` | Left out of the diff the agent reads |

PRs between branches of a repository that is itself a fork are reviewed normally.

## Security limit

GitHub runs the workflow file **as it is in the pull request**. A person with write access can therefore change it in their PR to read your `OPENROUTER_API_KEY` or to fake a result.

DevDigest lowers the risk: the workflow takes the runner and agent files from the base commit, and DevDigest rejects results that do not match GitHub's data for the run. This does not prove that the findings are genuine.

Protect the files with code owners, for example in `.github/CODEOWNERS`:

```
/.github/workflows/    @your-org/your-team
/.github/CODEOWNERS    @your-org/your-team
/.devdigest/           @your-org/your-team
```

Then turn on **Require review from Code Owners** for the default branch. This stops an unreviewed change from being merged. It does not stop a changed workflow from running on its own PR, so give write access only to people you trust with the key. Use a separate key for CI that you can revoke.

## How CI differs from the studio

A CI review gets the agent's prompt, model, strategy and skills, the PR title and description, and the diff. It does **not** get repository context, the PR's intent or project documents. Findings can differ from a studio run on the same PR.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| **The export failed** with a GitHub error | The token often lacks **Workflows: write** | Add the permissions above and export again |
| Job log: `OPENROUTER_API_KEY is empty or not set` | The secret is missing (or it is a Dependabot PR) | Add the Actions secret and re-run the job |
| “The CI runner is not built” | `agent-runner/dist` does not exist | [Build the runner](#build-the-runner) |
| Green check, notice “DevDigest is not on the base branch yet” | The agent or runner is not on the PR's base branch | Merge the setup PR, then push to the PR |
| Failed, `result unavailable` | The result was expired or deleted before DevDigest read it (GitHub keeps it 30 days), or the run was deleted | Re-run the job |
| Failed, `unverified result` | The result does not match the repository, PR, commit, run or agent that GitHub reports | Check the workflow in the PR for changes |
| Failed, `invalid result` | The result is too large or not in the expected format | Update the CI config with a freshly built runner |
| Failed, `failure` or another job conclusion | The job did not deliver a review | Open **View job** and read the log |
| The workflow stopped running after the default branch was renamed | The workflow names the default branch | Choose **Update CI config** |
| No runs appear | Results are read with your GitHub token | Check the token, then choose **Refresh** |
