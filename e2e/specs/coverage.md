# Coverage map

One row per flow. A flow's journey and asserted fixtures must stay true; update this table whenever a flow is added, renamed or retargeted. Fixtures are defined in [seed-fixtures.md](seed-fixtures.md).

| Flow | Journey | Route(s) | Asserted (text / URL) | Fixtures |
|------|---------|----------|-----------------------|----------|
| `01-app-boot` | cold root load, redirect to a repo's PR list | `/` → `/repos/<id>/pulls` | URL `/pulls`; `Pull Requests` | S1 only (≥1 repo) |
| `02-repo-pulls-detail` | PR list → open PR #482 → detail route | `/repos/<id>/pulls`, `/pulls/482` | `Add rate limiting to public API endpoints` (twice); `COST`; URL `/pulls/482` | repo, PR #482 |
| `03-agents` | agents list | `/agents` | `Security Reviewer` | agents |
| `04-pr-findings` | PR #482 → Agent runs tab → run accordion open | `/pulls/482?tab=findings` | `request changes`; `2 findings`; `Hardcoded Stripe secret key in commit`; URL `tab=findings` | PR #482, review, findings |
| `05-pr-diff` | PR #482 → Files changed tab | `/pulls/482?tab=diff` | `src/config.ts`; URL `tab=diff` | PR #482, `pr_files` |
| `06-onboarding` | add-repository form renders, no submit | `/onboarding` | `Add a repository`; `Repository URL` | none |
| `07-settings` | both settings sections render | `/settings/api-keys`, `/settings/models` | `API Keys`; `Feature Models` | none |
| `08-skills` | skills empty state → Add Skill menu → create modal, non-kebab name + blur shows the inline error (no submit) → seeded agent's Skills tab | `/skills`, `/agents/<id>?tab=skills` | `No skills yet`; `Import from URL`; kebab-case name hint; `Use lowercase letters, digits and single hyphens`; URL `/agents/`, `tab=skills`; `0 of 0 enabled` | agents (no skills seeded) |
| `09-pr-intent` | PR list → open PR #482 → Overview intent panel → Edit summary → Save → user marker | `/pulls/482` (Overview tab) | seeded intent summary; `Medium confidence`; `PAY-482`; `not fetched`; edited summary; `user`; `High confidence` | PR #482, `pr_intent` row |
| `10-smart-diff` | PR list → open PR #482 → Files changed tab → Smart order groups, inline finding cards, collapsed boilerplate group, Original order | `/pulls/482?tab=diff` | URL `tab=diff`; `Reviewer-ordered diff`; group labels `Core` `Tests` `Wiring` `Docs` `Boilerplate` and their DOM order (`stdoutInOrder` on `smart-diff-groups`); `● 2` on Core; `Hardcoded Stripe secret key in commit`; `blocker`; `N+1 query in user list endpoint`; `pnpm-lock.yaml` after expanding Boilerplate; `src/config.ts` and `docs/rate-limiting.md` in Original order | PR #482, `pr_files` (all 5 roles + patches), review, findings |
| `11-blast-radius` | PR list → open PR #482 → Overview Blast radius block (summary, symbol callers, endpoint and cron chips), collapse/expand the symbol, Graph ↔ Tree toggle, Prior PRs section title | `/pulls/482` (Overview tab) | `BLAST RADIUS` + `aria-label` `Blast radius`; summary `2` `symbols` `2` `callers` `2` `endpoints` `1` `cron/jobs` (in order); `rateLimit` `2 callers` `src/api/public/webhooks.ts:24` `src/jobs/reset-buckets.ts:12`; 2 caller links, first href `/acme/payments-api/blob/a1b2c3d4e5f6/src/api/public/webhooks.ts#L24`; `POST /webhooks/stripe`; `GET /public/status`; `0 * * * *`; `aria-expanded` false/true; `Blast radius graph` SVG; tree/graph exclusive; `PRIOR PRS TOUCHING THESE FILES` + `aria-label` `Prior PRs touching these files` | PR #482, repo (`clonePath: null`), index state / symbols / references / file rank / file facts / file edge |
| `12-project-context` | agents list → open seeded agent → Context tab on the uncloned seeded repo → not-cloned empty state (SPEC-01 AC-038, EC-09); proves `GET /repos/:id/project-docs` and `GET /agents/:id/context` answer | `/agents`, `/agents/<id>?tab=context` | URL `/agents/`, `tab=context`; `Repository not cloned yet`; `Clone or sync the repository to list its documents`; `0 attached` | agents (`Security Reviewer`), repo (`clonePath: null`; no attached paths seeded) |

Not covered (by design, they need a model or a mutation): running a review, attaching/reordering project docs on an agent or skill (the seeded repo has no clone; covered by `client/src/components/project-docs-picker/ProjectDocsPicker.test.tsx` and both `ContextTab.test.tsx`, and by the server it-tests), onboarding submit, agent create/edit/delete, skill create/edit/link/import/activate (covered by `server/test/skills.it.test.ts`, `skills-import.test.ts`, `reviews.it.test.ts`), finding dismiss, inline diff comments, Accept/Dismiss on an inline finding card (covered by `DiffTab.test.tsx`), settings save/test connection.

Known gaps in what a passing flow proves:
- `01` does not assert PR #482; it only proves client, API and DB answer (`flows/01-app-boot.flow.json:3`).
- `03` checks one of three seeded agents.
- `02` checks the COST column header, not a cost value.
- `10` cannot assert absence: that the lock file is hidden before the Boilerplate group is expanded is pinned by `DiffTab.test.tsx`, not by the flow.
- `11` does not assert the Prior PRs body (list, empty or degraded): e2e has no GitHub token or mock (A-10 in `specs/blast-radius.md`); that is covered by the server it-test with `MockGitHubClient` and `PriorPrs.test.tsx`. It does not click Resync (the seeded repo has `clonePath: null`).
- `11` pins the Tree/Graph states through the DOM (`blast-tree` / `blast-graph` counts), not through pixels.
- `12` proves only the not-cloned branch: no doc is ever listed, previewed or attached in e2e. It does not assert the `0 attached` count semantic beyond the text, nor the skill Context tab.
