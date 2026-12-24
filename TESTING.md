# Testing & CI strategy

DevDigest is five independent packages (no workspace), so testing is organised
as **one suite per package**, each with its own CI workflow, runner, and path
filter. A package's suite runs only when that package (or a package it depends
on at type-check time) changes.

## Philosophy — typological, not exhaustive

We do **not** chase line coverage. Each suite covers the *kinds* of things that
can break in that layer — one happy path plus the edge that actually matters per
workflow — and deliberately skips the rest. Concretely:

- **Test behaviour at the seams**, not implementation details. Routes, adapters,
  contracts, the review pipeline, the rendered component.
- **Mock the outside world.** LLMs, GitHub, and git are stubbed via
  `server/src/adapters/mocks.ts` so unit tests are hermetic and key-free.
- **One real integration per data-backed workflow**, against a real Postgres —
  not a mock DB — because the bugs there live in SQL, migrations, and wiring.
- **A few end-to-end browser flows** over the *main* user journeys, on seeded
  data, with no LLM in the loop.

If a test wouldn't catch a class of regression we care about, we don't write it.

## Suite map

| Suite | Package | Kind | Runner | Workflow | Docker? |
|-------|---------|------|--------|----------|---------|
| client | `client/` | component / unit (jsdom) | vitest | `client.yml` | no |
| server-unit | `server/` | unit (hermetic) | vitest | `server-unit.yml` | no |
| server-integration | `server/` | integration (real Postgres) | vitest | `server-integration.yml` | **yes** |
| reviewer-core | `reviewer-core/` | unit (engine) | vitest | `reviewer-core.yml` | no |
| mcp | `mcp/` | unit + in-memory MCP client (fake API) | vitest | `mcp.yml` | no |
| agent-runner | `agent-runner/` | unit + the built bundle run for real (`pnpm smoke`) | vitest + node script | `agent-runner.yml` | no |
| e2e web | `e2e/` | browser e2e (deterministic) | agent-browser + `run.ts` | `e2e-web.yml` | yes (stack) |

## What each suite covers

**client** — components render and react to interaction (React Testing Library
+ jsdom). `fetch` is mocked; no API, DB, or browser. Covers the PR-review
surface (list, diff, findings, run controls), the agent editor and agent evals
(case editor, run dialog, dashboards, comparison), the export wizard, the CI tab
and CI Runs.

**server-unit** — the DB-free majority: adapters, prompt assembly, grounding,
repo-intel ranking & indexing, pricing, route smoke, and the eval engine
(`evals-*.test.ts`: diff parsing, fingerprint, scoring, comparison, executor with
a fake model, contract copies in sync), and Export to CI (`ci-*.test.ts`,
`github-adapter-ci.test.ts`: generated workflow, bundle, result verification). The `typecheck` job also
runs on Windows, which doubles as the `@ast-grep/napi` prebuilt gate (install
fails there if the win32 prebuilt is missing).

**server-integration** — the `*.it.test.ts` files. Each starts a real Postgres
(pgvector) via testcontainers, builds the Fastify app, migrates + seeds, and
drives routes end-to-end: reviews + run lifecycle (incl. grounding), agents CRUD,
repo-intel symbol clamping, pulls comments, settings models, agent evals
(`evals-{cases,runs,dashboard}`: limits, start/cancel/restart, versions), Export to CI
(`ci-{export,sync,source-filter}`, GitHub mocked). They self-skip when Docker is
unavailable — also when `docker info` takes over 5 s — so read the skipped count: a
skipped run exits 0.

**reviewer-core** — the pure engine: `toReviewPayload` selection, prompt
construction, and a `reviewPullRequest` with a stubbed model → grounded findings.
No DB / GitHub / FS.

**mcp** — the stdio MCP server's tools over an in-memory MCP client with a fake
`fetch` (no API, no LLM): tool list and annotations, PR/agent resolution, run
polling, error hints, and the list_agents → run_agent_on_pr → get_findings scenario.

**agent-runner** — the CI runner with a stubbed model and `fetch`: manifest choice, run
identity, gate, publishing, secrets kept out of output. `pnpm build && pnpm smoke` then
runs the bundle as the exported workflow does, under three kinds of root `package.json`.

**e2e web** — deterministic agent-browser flows over the main journeys against a
real seeded stack, no model key. Flow map: [`e2e/specs/coverage.md`](e2e/specs/coverage.md).

## Running locally

```sh
# per package
cd client        && pnpm test           # + pnpm typecheck
cd reviewer-core && npm test
cd agent-runner  && pnpm test && pnpm build && pnpm smoke

# server — the unit/integration split (see note below)
cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'   # unit, no Docker
cd server && pnpm exec vitest run .it.test                      # integration, needs Docker
cd server && pnpm test                                          # both

# browser e2e — isolated, freshly seeded stack (needs the agent-browser CLI)
./scripts/e2e.sh
```

Other e2e run modes and their precondition: [`e2e/README.md`](e2e/README.md#run-locally).

## Conventions

- **Integration tests end in `*.it.test.ts`.** The unit lane excludes that glob
  (`vitest run --exclude '**/*.it.test.ts'`); the integration lane selects only
  it (`vitest run .it.test`). A DB-backed test that imports `test/helpers/pg.ts`
  must use the `.it.test.ts` suffix.
- **`server/package.json` is `skip-worktree`** (a local variant diverges from the
  committed file). CI therefore invokes the split with
  `pnpm exec vitest run …` rather than relying on committed `test:unit` /
  `test:integration` scripts.
- **Hermetic by default.** Reach for `src/adapters/mocks.ts` (MockLLMProvider,
  MockGitClient) rather than real network/keys.
- **E2E flows are deterministic batch JSON** — format and locator rules:
  [`e2e/specs/flow-format.md`](e2e/specs/flow-format.md).
- **CI is path-filtered per package.** Cross-package source aliases are encoded
  in each workflow's `paths:` (e.g. `reviewer-core/**` triggers `server-unit`
  because the server type-checks against `../reviewer-core/src`).
- **`server/clones/**` is runtime data** (git-ignored) and never collected by
  any suite.
