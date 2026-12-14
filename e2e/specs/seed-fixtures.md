# Seed fixtures the flows depend on

Source of truth: `server/src/db/seed.ts`, applied by `pnpm db:migrate && pnpm db:seed` (`scripts/e2e.sh:125-128`, `.github/workflows/e2e-web.yml:66-71`). If a value here changes in the seed, the flows listed under "Used by" break.

## Preconditions

- S1. The DB is freshly seeded and the demo repo is the only repo. Flows reach the PR list through `/`, which redirects to `repos[0]` (`client/src/app/page.tsx:15-18`); with other repos present, `02`/`04`/`05` can land on the wrong repo. `01` only needs one repo, so it is order-independent (`flows/01-app-boot.flow.json:3`).
- S2. Seeding is idempotent per entity, but the PR, its files, commit, review and findings are inserted only inside `if (!pr)` (`seed.ts:99-176`). A DB that already has PR #482 is not repaired by re-seeding. Exception: the repo-intel index rows (blast-radius fixtures below) are seeded outside `if (!pr)` and are idempotent (`onConflictDoNothing`; the `references` fixture rows are deleted and re-inserted), so re-seeding repairs them.
- S3. No API key or model is configured; none is needed (see [../docs/architecture.md](../docs/architecture.md)).

## Fixtures

| Fixture | Value | Ref | Used by |
|---------|-------|-----|---------|
| Workspace / user | `default` / `you@local` | `seed.ts:28-29` | all (implicit) |
| Repo | `acme/payments-api`, default branch `main`, `clonePath: null` (so the project-docs list answers `reason: not_cloned`) | `seed.ts:83-88` | 01, 02, 04, 05, 11, 12, 13 |
| PR number | `482` | `seed.ts:105` | 02, 04, 05 (`wait --url /pulls/482`), 09, 10, 11, 13 |
| PR title | `Add rate limiting to public API endpoints` | `seed.ts:106` | 02, 04, 05 (`find text … click`), 09, 10, 11, 13 |
| PR status | `needs_review`; PR list defaults to the `needs_review` filter | `seed.ts:114`; `client/src/app/repos/[repoId]/pulls/page.tsx:39-40` | 02, 04, 05 (row must be visible without changing the filter) |
| PR file path | `src/config.ts` (+4/-0); also `src/middleware/ratelimit.ts`, `src/api/public/webhooks.ts`, `src/api/users.ts` | `seed.ts` (`pr_files` block) | 05, 10 |
| PR files per Smart-diff role | `src/config.ts`, `src/api/users.ts` (core); `src/middleware/ratelimit.test.ts` (tests); `.env.example` (wiring); `docs/rate-limiting.md` (docs); `pnpm-lock.yaml` (boilerplate). All 5 groups are non-empty; `src/config.ts` is core because its basename has no `.config.` infix | `seed.ts` (`pr_files` block) | 10 |
| `src/config.ts` patch | one hunk `@@ -9,3 +9,7 @@` whose new line 12 is the seeded CRITICAL finding's line, so its inline card renders under that line (and the brief focus target line 12 is rendered and marked) | `seed.ts` (`configPatch`) | 10, 13 |
| `src/api/users.ts` patch | one hunk at lines 10-20; it does NOT reach line 45, so the seeded WARNING finding is unanchored and renders in the end-of-file block | `seed.ts` (`usersPatch`) | 10 |
| Small patches of the extra role files | `ratelimit.test.ts`, `.env.example`, `docs/rate-limiting.md`, `pnpm-lock.yaml` each carry a 1-3 line hunk so their cards open without `No diff text available` | `seed.ts` (`pr_files` block) | 10 |
| Review | `kind: review`, `verdict: request_changes`, `score: 61`, `model: 'seed'`; no agent id or run id is set (Smart diff treats agentless reviews as one bucket, so its findings are the selected ones) | `seed.ts:136-147` | 04, 10 |
| Finding 1 | CRITICAL, `Hardcoded Stripe secret key in commit`, `src/config.ts:12` | `seed.ts:150-162` | 04, 10 (inline card, `blocker` label) |
| Finding 2 | WARNING, `N+1 query in user list endpoint`, `src/api/users.ts:45-52` | `seed.ts:163-174` | 04 (count only), 10 (unanchored block) |
| PR intent | `pr_intent` row for PR #482: `source: model`, class `feature`, confidence `medium`, summary `Add token-bucket rate limiting to the public API so unauthenticated clients cannot abuse it.`, sources include `ticket_key PAY-482` (`referenced_not_fetched`) | `seed.ts` (`PR #482 intent` block) | 09 (flow saves a user edit; later flows do not read it) |
| PR brief | `pr_brief` row for PR #482 (not generated at run time): `head_sha` = the PR's `headSha` (not outdated), summary `Adds a token-bucket rate limiter to the public API and wires its limits through configuration. …`, one risk (`security`, `high`, title `Rate-limit settings added next to a hardcoded secret`, `file_refs: ['src/config.ts:12']`), one review-focus item (`src/config.ts` line 12, reason `New rate-limit settings sit next to a credential-like value.`), `missing_inputs: ['blast', 'specs']` | `seed.ts` (`PR #482 brief` block) | 13 |
| Index state | `repo_index_state` for the demo repo: `status: full`, `last_indexed_sha: a1b2c3d4e5f6` (equals the PR's `headSha`, so caller links pin that SHA), `indexer_version: 2`; the repo has `clonePath: null`, so blast is served from the persistent index only | `seed.ts` (`repo-intel index fixture` block) | 11 |
| Symbols | `rateLimit` (`src/middleware/ratelimit.ts:20-70`), `handleWebhook` (`src/api/public/webhooks.ts:10-40`), `resetBuckets` (`src/jobs/reset-buckets.ts:5-20`) | `seed.ts` (`t.symbols`) | 11 |
| References to `rateLimit` | `decl_file` `src/middleware/ratelimit.ts`, from `src/api/public/webhooks.ts:24`, `src/jobs/reset-buckets.ts:12`, and same-file `src/middleware/ratelimit.ts:90` (excluded from callers) | `seed.ts` (`t.references`) | 11 |
| File rank | `webhooks.ts` 0.2 / p90, `reset-buckets.ts` 0.1 / p70, `ratelimit.ts` 0.3 / p95 (callers are inner-joined to `file_rank`, so each needs a row) | `seed.ts` (`t.fileRank`) | 11 |
| File facts | `webhooks.ts` endpoint `POST /webhooks/stripe`; `reset-buckets.ts` cron `0 * * * *`; `src/api/public/index.ts` endpoint `GET /public/status` | `seed.ts` (`t.fileFacts`) | 11 |
| File edge | `src/api/public/index.ts` imports `src/jobs/reset-buckets.ts` (the importer hop that attaches `GET /public/status`) | `seed.ts` (`t.fileEdges`) | 11 |
| Agents | `General Reviewer`, `Security Reviewer`, `Performance Reviewer`, `API Contract Reviewer`, all enabled, openrouter / `deepseek/deepseek-v4-flash` | `seed.ts:180-214` | 03 (`Security Reviewer` only), 08, 12 (`Security Reviewer`; no `agent_context_docs` rows are seeded, so it has no attached paths), 14 (`Security Reviewer` row on `/eval` shows `No runs yet`: no `eval_runs` and no `eval_cases` are seeded; the flow creates one case) |

Derived UI strings the flows assert:

| Flow text | Derived from | Ref |
|-----------|--------------|-----|
| `request changes` | `verdict.replace("_", " ")` in the run accordion badge | `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/ReviewRunAccordion.tsx:94-96` |
| `2 findings` | `{n} finding{s}` over the two seeded findings | `ReviewRunAccordion.tsx:99-101` |
| newest run open by default | `defaultOpen={i === 0}` | `…/FindingsTab/FindingsTab.tsx:163` |
| `Agent runs` / `Files changed` | tab labels | `…/PrDetailHeader/PrDetailHeader.tsx:117-118` |
| `tab=findings` / `tab=diff` | tab key written to the URL via `?tab=` | `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:60,68`; `PrDetailHeader.tsx:117-118` |
| `Reviewer-ordered diff` | Files changed header, `smartDiff.reviewerOrdered` | `client/messages/en/prReview.json` |
| `Core` / `Tests` / `Wiring` / `Docs` / `Boilerplate` | Smart-diff group labels, rendered as written (no CSS uppercase) | `client/messages/en/prReview.json` (`smartDiff.*Label`) |
| `● 2` | Core group counter: number of FILES with findings (2 findings in 2 files) | `…/DiffTab/_components/SmartDiffGroup/SmartDiffGroup.tsx` |
| `blocker` | line label of a CRITICAL finding, `smartDiff.lineLabel.CRITICAL` | `client/messages/en/prReview.json` |
| `Repository not cloned yet` / `Clone or sync the repository to list its documents` / `0 attached` | agent Context tab empty state for `reason: not_cloned` (`picker.notCloned.*`) and the count shown when the list is unknown (`picker.attachedOnly`) | `client/messages/en/projectContext.json`; `client/src/components/project-docs-picker/ProjectDocsPicker.tsx` | 12 |
| `Pull Requests` | list page title `list.title` | `client/messages/en/prReview.json:66`, `pulls/page.tsx:76` |
| `BLAST RADIUS` / `PRIOR PRS TOUCHING THESE FILES` | section titles `blast.title` / `blast.priorPrs.title`, CSS-uppercased by `SectionLabel` (F8); the flow also reads the exact text from the section's `aria-label` | `client/messages/en/blast.json`; `client/src/vendor/ui/primitives/SectionLabel.tsx:22` | 11 |
| `2` `symbols` `2` `callers` `2` `endpoints` `1` `cron/jobs` | blast summary row, expected API counts `2 symbols / 2 callers / 2 endpoints / 1 cron` from the index fixtures above | `…/OverviewTab/_components/BlastRadiusPanel/_components/BlastSummary/BlastSummary.tsx`; `blast.json` `stat.*` | 11 |
| `2 callers`, `src/api/public/webhooks.ts:24`, `src/jobs/reset-buckets.ts:12` | `rateLimit` node: `callerCount` plural and `file:line` caller links | `…/BlastTree/BlastTree.tsx` | 11 |
| `Collapse rateLimit` / `Expand rateLimit`, `graph` / `tree`, `Blast radius graph` | node toggle `aria-label`, view-toggle button text, graph SVG `aria-label` | `blast.json` (`collapse`, `expand`, `view.*`, `graph.ariaLabel`) | 11 |
| `COST` | list header, CSS-uppercased | `pulls/styles.ts:105` |

## Invariants

- S4. Seeded PR #482 has exactly 2 findings in one review; flow `04` hard-codes `2 findings`. Adding a finding or a second seeded review requires updating `04` and `10` (the Core counter `● 2`).
- S8. Smart-diff flow `10` relies on the Smart-diff group of each seeded file (`classifyFile`): renaming or moving a seeded path can change its role, so update `server/test/smart-diff.it.test.ts` and flow `10` together.
- S5. The seeded review has no `agent_runs` row, so it has no cost/token data; `02` asserts only the COST column header, not a value (`PRRow.tsx:62-63` renders `formatUsd(pr.cost_usd)` muted when null).
- S6. `pr_files` holds 8 rows while `files_count` is 9 (`seed.ts` `filesCount` vs the `pr_files` block); flows must not assert a file count.
- S7. Static UI strings with no seed dependency: `Add a repository`, `Repository URL` (`client/src/app/onboarding/_components/AddRepoView/AddRepoView.tsx:77,94`); settings section routes `api-keys`, `models` (`client/src/app/settings/[section]/_components/SettingsView/constants.ts:5-6`).
- S9. Blast flow `11` expects exactly the index fixtures above: changing a fixture row changes the asserted counts (`2 callers`, `2 endpoints`, `1 cron/jobs`) and `server/test/repo-intel-blast.test.ts`. `GET /public/status` is reached transitively through the file edge, not by a direct reference. Prior PRs content is never asserted: e2e has no GitHub token or mock, so that section settles into a degraded state (A-10 in `specs/blast-radius.md`).
