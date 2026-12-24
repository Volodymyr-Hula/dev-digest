# UI architecture

How `@devdigest/web` is put together and why. Concrete, testable behaviour per route lives in [../specs/pages.md](../specs/pages.md); the HTTP client contract in [../specs/api-client.md](../specs/api-client.md).

## Server vs Client Components

The whole app is effectively client-rendered; the server side is a thin shell.

| Layer | Kind | Evidence |
|-------|------|----------|
| `src/app/layout.tsx` | **Server** (async). Resolves `locale` + `messages` via `next-intl/server`, injects the no-FOUC theme script, mounts `NextIntlClientProvider` > `Suspense` > `Providers`. | `layout.tsx:15-16,21,28-30` |
| `src/app/agents/page.tsx`, `src/app/settings/[section]/page.tsx` | **Server** — no directive, only render a client view. | `agents/page.tsx:5-7`, `settings/[section]/page.tsx:5-7` |
| Every other `page.tsx` (`/`, `/onboarding`, `/repos/:repoId/pulls`, `…/:number`, `/agents/:id`) | **Client** — `"use client"` at the page itself because they read `useParams` / `useSearchParams` / `useRouter` and call query hooks. | first lines of each file |
| `src/lib/providers.tsx`, `repo-context.tsx`, `theme.tsx`, `toast.tsx`, `lib/hooks/*.ts` | **Client** (state, context, TanStack Query). | `"use client"` at top |
| `src/components/**`, `_components/**` | **Client** — every `.tsx` carries the directive except `run-trace-drawer/_components/atoms.tsx` (pure presentational, imported only by client files, so it is client by inheritance). | `grep -L "use client"` |
| `src/i18n/request.ts` | Server-only (`node:fs`). | `request.ts:3-4` |

Why `'use client'` sits so high:

- Data comes from a **separate Fastify API** (`apiFetch` → `NEXT_PUBLIC_API_BASE`), not from server-side fetches; there is no auth and no server data layer in `client/`. TanStack Query owns caching, polling and invalidation in the browser, so any component that touches a hook must be a Client Component.
- Route state is URL-driven (`?tab`, `?status`, `?trace`, and on the PR page `?file` / `?line`), which needs the client-only `useSearchParams`. That is also why the root layout wraps `Providers` in `<Suspense fallback={null}>` (`layout.tsx:29`) — Next requires a Suspense boundary above `useSearchParams` consumers.
- The two Server `page.tsx` files exist only because they have no route-level hooks; the directive lives one level down in `_components/<View>`.

When adding a page: put `"use client"` on the page only if it calls hooks/router itself; otherwise keep the page a Server Component and push the directive into the colocated view.

## Providers tree

```mermaid
flowchart TD
  RL["RootLayout (server)"] --> NI["NextIntlClientProvider (locale, messages)"]
  NI --> SU["Suspense fallback=null"]
  SU --> QC["QueryClientProvider"]
  QC --> TH["ThemeProvider"]
  TH --> TO["ToastProvider"]
  TO --> RP["RepoProvider"]
  RP --> PG["page → AppShell → view"]
```

Order is defined in `lib/providers.tsx:47-50`. Dependencies that fix the order:

- `RepoProvider` calls `useRepos()` (`repo-context.tsx:26`), so it must sit **inside** `QueryClientProvider`.
- `QueryClient` defaults (`providers.tsx:27-29`): `retry: 1`, `staleTime: 30_000`, `refetchOnWindowFocus: false`. Individual hooks override (e.g. `usePulls` re-enables focus refetch).
- Global error surfacing lives on the query and mutation caches (`providers.tsx:34-43`); which errors toast is pinned in [api-client spec](../specs/api-client.md#how-errors-surface-contract-for-callers).
- `notify` (`toast.tsx:34`) is a module-level bridge: non-React code (the query cache, `useRunEvents`) raises toasts through `activePusher`, which the mounted `ToastProvider` registers. Before the provider mounts, `notify.*` is a silent no-op.
- `ThemeProvider` reads the attribute set by `themeNoFlashScript` (`theme.tsx:44`) so SSR markup (`data-theme="dark"` in `layout.tsx:19`) and the stored `dd-theme` agree before paint.
- `RepoProvider` resolves the active repo: URL `/repos/:id` > `localStorage["dd-repo"]` > first repo (`repo-context.tsx:47-48`).

`AppShell` (`components/app-shell/AppShell.tsx`) is **not** a provider: every page except `/onboarding` renders it itself with its own `crumb`. It wires `@devdigest/ui`'s `AppFrame` to the command palette (`⌘/Ctrl+K`), shortcuts help (`?`) and `g`-then-key navigation (`useGlobalShortcuts.ts`), and builds the `ShellContext` (`useShellContext.ts`).

## Data flow

```mermaid
flowchart LR
  P["page / view (client)"] -->|"useQuery / useMutation"| H["lib/hooks/*"]
  H -->|"api.get/post/put/del"| A["lib/api.ts apiFetch"]
  A -->|"fetch API_BASE+path"| S[("Fastify API")]
  S -.->|"JSON or ApiError"| A
  A -.-> H -.->|"data, isLoading, isError, error"| P
  H -->|"invalidateQueries / setQueryData"| QCc[("QueryClient cache")]
  S -.->|"SSE /runs/:id/events"| E["useRunEvents (EventSource)"]
  E -.->|"RunEvent[]"| P
```

Rules the code follows:

1. Components never call `fetch`; they use a hook from `src/lib/hooks/*` (barrel `hooks/index.ts` re-exports `core`, `agents`, `reviews`, `trace`, `repo-intel`, `skills`, `conventions`, `intent`, `smart-diff`, `blast-radius`, `brief`, `evals`).
2. Hooks call `api.*` (`lib/api.ts:65`) which wraps `apiFetch`; failures are normalised to `ApiError` (see [api-client spec](../specs/api-client.md)).
3. Pages consume `{data, isLoading, isError, error, refetch}` and map them to `Skeleton` / `ErrorState` / `EmptyState` from `@devdigest/ui` (details per route in the pages spec).
4. Mutations write back through the cache, not through local state.

### Query keys and invalidation

| Key | Hook (`lib/hooks/…`) | Invalidated / written by |
|-----|------|------|
| `["settings"]` | `useSettings` core:23 | `useUpdateSettings` **sets** it from the response (core:34) |
| `["secrets-status"]` | `useSecretsStatus` core:58 | `useTestConnection` on `res.ok` (core:51) |
| `["provider-models", provider]` | `useProviderModels` agents:84, `staleTime` 5 min | `useTestConnection` on `res.ok` (core:50) |
| `["repos"]` | `useRepos` core:67 | `useAddRepo` (78), `useRefreshRepo` (87), `useDeleteRepo` (97) |
| `["pulls", repoId]` | `usePulls` core:102, polls 60 s | `useRefreshRepo` (88) |
| `["pull", prId]` | `usePullDetail` core:114 | nothing in code |
| `["agents"]`, `["agent", id]` | `useAgents`, `useAgent` | create/update/delete (agents:38,66,77); update also **sets** `["agent", id]` (67); delete **removes** it (78) |
| `["reviews", prId]` | `usePrReviews` reviews:51 | `useDeleteRun`, `useDeleteReview`, `useFindingAction` (only if `prId` passed), `invalidateRunResults` |
| `["pr-runs", prId]` | `usePrRuns` reviews:40, polls 4 s while any run `queued` or `running` | `useDeleteRun`, `invalidateRunResults` |
| `["pr-active-runs", prId]` | `usePrActiveRuns` reviews:28, polls 4 s while non-empty | `invalidateRunResults` |
| `["smart-diff", prId]` | `useSmartDiff` (`GET /pulls/:id/smart-diff`); key helper `smartDiffKey` | `invalidateRunResults` |
| `["agent-run-estimates"]` | `useAgentRunEstimates` (`multi-agent.ts`; `GET /agents/run-estimates`) | nothing |
| `["multi-agent-latest", prId]` | `useLatestMultiAgentRun` (`GET /pulls/:id/multi-agent`; `enabled` only with a `prId`) | `useStartMultiAgentRun` |
| `["multi-agent-run", id]` | `useMultiAgentRun` (`GET /multi-agent-runs/:id`), polls 2 s while a column is `queued` or `running` | `useFindingAction` and the eval-case mutations (`invalidateFindings`), by prefix |
| `["pr-comments", prId]` | `usePrComments` reviews:91 | `useCreatePrComment` (113) |
| `["run-trace", runId]` | `useRunTrace` trace:12, `retry: false` | nothing |
| `["pr-intent", prId]` | `usePrIntent` intent:12 (`GET /pulls/:id/intent`, never calls the LLM; `enabled` only with a `prId`) | `useUpdatePrIntent` (intent:25, `PUT`) and `useDerivePrIntent` (intent:33, `POST …/derive`) both `invalidateQueries` on success |
| `["pull-blast", prId]` | `useBlastRadius` (`blast-radius.ts`; `GET /pulls/:id/blast`; `enabled` only with a `prId`); key helper `blastRadiusKey` | `useResyncWatch` invalidates it once the index state changes after a resync |
| `["pull-prior-prs", prId]` | `usePriorPrs` (`blast-radius.ts`; `GET /pulls/:id/prior-prs`); key helper `priorPrsKey` | nothing in code |
| `["eval-cases", agentId]` | `useEvalCases` (`evals.ts`; `GET /agents/:id/eval-cases`) | case create/update/delete/confirm and `useRunEvalCase` (prefix `["eval-cases"]`); `useStartEvalRun`, `useCancelEvalRun`, `useStartEvalRuns` through `invalidateEvalData` |
| `["eval-case", id]` | `useEvalCase` (`GET /eval-cases/:id`) | create/update/confirm/from-finding **set** it from the response; delete **removes** it; `useRunEvalCase` invalidates it |
| `["eval-agent-dashboard", agentId, days]` | `useEvalAgentDashboard` (`GET /agents/:id/eval-dashboard?days=`), **polls 4 s** | `invalidateEvalData` (prefix `["eval-agent-dashboard", agentId]`, or all agents when the id is unknown) |
| `["eval-dashboard"]` | `useEvalDashboard` (`GET /eval-dashboard`), **polls 4 s** | `invalidateEvalData`, so every case or run mutation refreshes it |
| `["eval-run", id]` | `useEvalRun` (`GET /eval-runs/:id`) | `useCancelEvalRun` |
| `["eval-compare", base, target]` | `useEvalCompare` (`GET /eval-runs/compare?base=&target=`; `enabled` only with both ids) | nothing |
| `["repo-intel-state", repoId]`, `["context", repoId]` | `repo-intel.ts`, `core.ts:123` | `useRepoIntelStatus` and `useResyncRepoIntel` are used by the Blast radius panel (`["repo-intel-state", repoId]` is polled every 1.5 s while a resync is watched; `useResyncRepoIntel` invalidates it on success); the `context` hooks have no component (see Open items) |

Keys are inline string tuples, not a central factory; keep a new key's first element unique and put `repoId`/`prId` second so prefix invalidation works.

### Live run updates (SSE + polling)

Two complementary channels, both keyed on the server's `agent_runs` rows:

- **Polling = source of truth for "is a run in flight".** `usePrActiveRuns` returns `GET /pulls/:id/runs/active`; it refetches every 4 s while the list is non-empty and stops when empty (`reviews.ts:33`). The PR page derives `liveRunIds` / `reviewRunning` from it (`[number]/page.tsx:48-49`), so state survives reload and device change. `usePrRuns` does the same for the timeline (`reviews.ts:45-46`).
- **SSE = the live log only.** `useRunEvents(runIds)` (`reviews.ts:168`) opens one `EventSource` per run at `${API_BASE}/runs/:id/events`, listens on default `message` plus named `info|tool|result|error` events (`reviews.ts:197-199`), accumulates `RunEvent[]`, and sets `running=false` when all streams error/close (`reviews.ts:200-204`). An `error`-kind event also raises a toast (`reviews.ts:189`), because runtime agent failures never pass through the query/mutation error handlers. Non-JSON frames are ignored.
- **Completion handoff.** `RunStatus` renders the stream via `LiveLogStream` and calls `onDone` on the `running` true→false edge (`RunStatus.tsx`, effect on `running`). The page's `onRunDone` then calls `invalidateRunResults` (`reviews.ts`: active runs, run history, reviews, smart diff) — that is how the final findings appear without reload. The stream is open only on the Agent runs tab, so the same helper also runs when a run leaves the polled `usePrActiveRuns` list (any tab), when an agent run in `useMultiAgentRun` finishes or is already finished on load (results page), and when `useStartMultiAgentRun` succeeds (the run may end while no page watches it).
- `RunTraceDrawer` (`components/run-trace-drawer`, shared by the PR page and the multi-agent results page) can stream too (`useRunEvents(running ? [runId] : [])`). The PR page never passes `running`, so the drawer there always shows the persisted trace.
- The multi-agent results page follows a run by polling only and passes `running` to its single drawer. One stream per agent would use up the browser's ~6 HTTP/1.1 connections per host.
- CSP `connect-src` allows only `'self'` + `API_BASE` (`next.config.mjs`), which covers both fetch and `EventSource`.

## Agent evals

Hooks are in `src/lib/hooks/evals.ts`. The two dashboard queries poll every 4 s (`POLL_MS`) for as long as they are mounted, with no stop condition, because a run can be started from another tab or by "Run all agents"; the case list and run detail do not poll. A case mutation that changes whether a finding has an eval case (`useCreateEvalCase`, `useUpdateEvalCase`, `useDeleteEvalCase`, `useCreateCaseFromFinding`) also invalidates `["reviews"]`, because a finding carries `eval_case_id`. `useStartEvalRuns` ("Run all agents") resolves even when some starts fail and returns one `{ agentId, name, run, error }` per agent, so the global mutation toast does not fire once per agent; the caller lists the failures.

Where it shows:

- `/eval` (`app/eval/`): `EvalDashboardView` (latest run per agent in `AgentEvalTable`, `RecentRuns`, "Run all agents" through `RunEvalsDialog`). `/eval/agents/:id` (`app/eval/agents/[id]/`): trend chart, run history, run detail, compare modal and a drop banner. The period (`?days=`: 7, 30 or 90, default 30 — `EVAL_PERIODS` in `src/lib/eval-format.ts`) is parsed by `parseDays` in `app/eval/agents/[id]/helpers.ts`, and `withParam` rewrites one search param and keeps the others.
- Agent editor, `?tab=evals` (`EvalsTab`): metric cards, case list, "Run all evals" with a progress bar from the polled dashboard's `running` run, and Cancel. `useRefetchOnRunProgress` refetches the case list when the running run's `executions_done` changes, so each case's last result follows the run.
- PR page and multi-agent results page: `FindingEvalCases` (`components/finding-eval-cases`) wraps the findings (and the diff) and provides `EvalCaseContext` (`components/finding-card/EvalCaseContext.tsx`). A `FindingCard` shows "Turn into eval case" / "View eval case" only inside that provider, so cards rendered elsewhere need no `QueryClient`. A new draft case opens in `CaseEditor`; an active one flips the button after the `["reviews"]` refetch.

Shared pieces in `src/components/`: `eval-case-editor` (`CaseEditor`, used by the agent tab and the PR page), `run-evals-dialog` (trials 1-5, default 1, `MIN/MAX/DEFAULT_EVAL_TRIALS`), `eval-metric-cards`, `eval-run-status` (`EvalRunStatusBadge`) and `focus-modal` (`FocusModal`: the design-system `Modal` plus focus-in, Tab cycling and Escape for the topmost modal only). Strings are in the `eval` namespace (`messages/en/eval.json`, registered in `src/test/intl.tsx`).

## PR intent panel

`OverviewTab` (`repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`) now takes `prId` from the page and renders `IntentPanel` above the PR description. `IntentPanel` (`OverviewTab/_components/IntentPanel/IntentPanel.tsx`) reads `usePrIntent`, and writes with `useUpdatePrIntent` (user edit, `PUT`) and `useDerivePrIntent` ("Derive now" / re-derive, `POST`); mutation errors are toasted by the global `MutationCache.onError`, so the panel adds no local toast and keeps the edit form open when a save fails. States: loading skeleton, `ErrorState` with retry, an empty state with "Derive now" when the API returns `intent: null`, and the filled panel (class and confidence badges, a "user" marker for `source === 'user'`, a "stale" marker when `stale`, a low-confidence notice, summary, rationale, in/out-of-scope lists, sources, the model that derived it). Confidence comes from the server, not the model. Its children live in its own `_components/`:

- `IntentEditForm` — inline editor (class select, summary, scope lists); each control sits inside a real `<label>`, which the e2e flow relies on (see [../../e2e/docs/architecture.md](../../e2e/docs/architecture.md)).
- `IntentSources` — one row per source: kind, ref, status (icon + label), doc version, role, and a hint for `not_found` / `referenced_not_fetched` / `skipped_pull_request`.

Strings are in the `prIntent` messages namespace (`messages/en/prIntent.json`, registered in `src/test/intl.tsx` for tests). The `review_intent` entry of the client-local `FEATURE_MODELS` mirror (`src/lib/feature-models.ts`) is labelled "PR Intent (classifier)" with default `openrouter` / `deepseek/deepseek-v4-flash`, matching `FEATURE_MODELS` in `server/src/vendor/shared/contracts/platform.ts:53-58`; keep the two in sync.

## Blast radius and prior PRs (Overview tab)

`OverviewTab` (`repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`) renders, in order, `PrBriefSection` (see [PR Brief](#pr-brief-overview-tab)), `IntentPanel`, `BlastRadiusPanel`, `PriorPrs` and the PR description. The page passes `prId`, `repoId`, `repoFullName` (`owner/repo`, `null` until the repo loads) and `headSha`; with a `null` repo or sha the caller rows render as plain text instead of GitHub links. Both panels read the API only (no LLM); server behaviour: [../../server/docs/architecture.md](../../server/docs/architecture.md#blast-radius).

`BlastRadiusPanel` (`OverviewTab/_components/BlastRadiusPanel/BlastRadiusPanel.tsx`) reads `useBlastRadius`. States: loading skeleton (`blast-loading`), `ErrorState` with retry, an empty state when there are no callers **and** the response is not degraded, otherwise the data. Degraded responses are a 200, so the panel shows the data under a `DegradedBadge`. Counts come from `counts` or, when the server omitted them, are derived from the tree (`countsOf`, `helpers.ts`); symbols are ordered by rank desc then name (`sortDownstream`). Children in its `_components/`:

- `BlastSummary` — the counts row: symbols, callers, endpoints, cron/jobs.
- `BlastTree` (default view) — one collapsible node per changed symbol, open by default; callers as `file:line` links pinned to the PR head sha (`githubBlobUrl`, `src/lib/github-urls.ts`), endpoint chips, cron chips. The "Top N callers shown" hint appears only when `callers_truncated` is set, and N is `limits.max_callers_per_symbol` from the response, not a client constant.
- `BlastGraph` — hand-rolled SVG, three columns: changed symbol, caller, endpoint/cron, joined by bezier edges, with a legend. Layout is the pure `layoutGraph` in `BlastGraph/helpers.ts` (fixed node sizes, deterministic). Edge attribution: when any caller of a symbol carries its own `endpoints` / `crons`, a caller to endpoint/cron edge is drawn only from the callers that carry that label; against an older response with no per-caller fields, every endpoint/cron of the symbol is attached to every caller. A symbol with no callers, or a label no caller carries, links straight from the symbol so nothing is orphaned. Symbols dedupe by file + name, callers by file + name, endpoints/crons by label. Caller nodes link to GitHub like the tree.
- `DegradedBadge` — warning badge with the text for `reason` (`blast.degraded.<reason>`), plus a "Resync index" button only for `index_partial`, `index_failed` and `no_data` (`RESYNCABLE_REASONS`, `DegradedBadge/constants.ts`); `flag_off` and `repo_too_large` cannot be fixed from the UI. The button runs `useResyncRepoIntel` (`POST /repos/:id/resync`); a failed resync is toasted by the global `MutationCache.onError`.

The Tree/Graph toggle is local state (`view`, default `tree`; views listed in `BLAST_VIEWS` in `BlastRadiusPanel/constants.ts`). A degraded response without a `reason` shows the `degraded.unknown` fallback text, with no resync button.

**Resync watch.** `useResyncWatch` (`BlastRadiusPanel/useResyncWatch.ts`) starts after a successful resync: it snapshots `lastIndexedSha` and `updatedAt` of the index state, polls `useRepoIntelStatus(repoId, true)` every 1.5 s, and when either value differs it stops and invalidates `blastRadiusKey(prId)` so the panel refetches. It gives up after `RESYNC_WATCH_MAX_MS` (2 min) and leaves the badge as it was (with no clone, e.g. in e2e, the index never advances). The button shows "Resyncing…" while the mutation is pending or the watch runs.

`PriorPrs` (`OverviewTab/_components/PriorPrs/PriorPrs.tsx`) reads `usePriorPrs`: per item `#N` (a GitHub link when `repoFullName` is known), title, author, merge date (`merged_at` cut to `YYYY-MM-DD`) and the overlapping files. Empty copy shows only when not degraded. A degraded response (`no_github_token`, `github_failed`, `rate_limited`) shows a note with the reason's text (`blast.priorPrs.degraded.<reason>`) and any history that still came back.

Strings for both panels are in the `blast` messages namespace (`messages/en/blast.json`, registered in `src/test/intl.tsx` for tests). Its keys are `degraded.*` (one per blast reason), `priorPrs.*` (including `priorPrs.degraded.*`), `graph.*` (including `graph.legend.*`), `stat.*`, `view.*`.

## PR Brief (Overview tab)

`PrBriefSection` (`OverviewTab/_components/PrBriefSection/PrBriefSection.tsx`) is the first block of `OverviewTab`. The page passes `changedPaths` (the PR's file paths) and `onOpenFile`; `OverviewTab` also builds a `VerdictBanner` from the newest review that has a verdict (`selectLatestVerdictReview`, `OverviewTab/helpers.ts`) and passes it in, so the banner renders under the brief header. Server behaviour: [../../server/docs/architecture.md](../../server/docs/architecture.md#pr-brief).

Hooks (`src/lib/hooks/brief.ts`, query key `["pr-brief", prId]`): `usePrBrief` reads `GET /pulls/:id/brief` and never triggers generation; `useGenerateBrief` posts `POST /pulls/:id/brief` and on success writes the response into the query cache (no refetch). A failed POST is toasted by the global `MutationCache.onError`.

States of the section:

- loading: `SectionLabel` plus a skeleton; load error: `ErrorState` with retry (`brief.loadError`).
- no stored brief: an empty panel with a "Generate brief" button (`brief-empty`); only a click generates.
- a stored brief: summary, `BriefFacts` (intent snapshot and risk areas left, blast snapshot right; a `null` snapshot renders no block), `ReviewFocus`. `BriefHeader` shows the Refresh button, an "Outdated" badge when the response has `stale: true`, the model / tokens / cost / age line and "Generated without: …" for `missing_inputs`.
- while a generate request is pending a `BriefSkeleton` replaces the brief and the buttons are disabled; a failed request keeps the previous brief and shows an inline `ErrorState` with Retry (`brief-error`).

`RiskAreas` rows expand (`aria-expanded`) to show the explanation and each file ref; `ReviewFocus` items are `file:line — reason` buttons. Refs are parsed by `parseFileRef` (`path`, `path:line`, `path:start-end`, `PrBriefSection/helpers.ts`). A ref opens in Files changed only when its path is in `changedPaths`; otherwise a "File not in this PR's diff" notice is shown. Model text is rendered as plain text. Strings: `brief` messages namespace (`messages/en/brief.json`).

### Opening a file and line from the PR page URL

The PR page (`repos/[repoId]/pulls/[number]/page.tsx`) reads two more search params besides `tab` and `trace`:

| Param | Meaning |
|-------|---------|
| `file` | path of a changed file to open in the Files changed tab (`targetFile`) |
| `line` | line of that file; only an integer >= 1 counts, anything else is `null` (`targetLine`) |

`openFile(file, line)` sets `tab=diff`, `file` and `line` in one `router.replace` (`setParams`; a `null` value removes the param). `setTab` drops `file` and `line`, so a stale target does not fire again. `DiffTab` receives `targetFile` / `targetLine` and builds a `target`; `SmartDiffGroup` opens (`forceOpen`) the role group that contains the file, and `DiffViewer` passes `{ line }` to the matching `FileCard` only. The card opens even when it is over the auto-expand size, then scrolls once per target to the line (highlighted, RIGHT-side lines of the new file: context or added) or, when the line is not in any rendered hunk, to the file header; in that case `TargetNotice` (`components/diff-viewer/FileCard/_components/TargetNotice`) shows "Line N is not in the diff — showing file". `TargetNotice` is its own component so the shared diff viewer reads the `brief` namespace only when the notice shows.

## Internationalisation (next-intl)

- Single locale `en`, **no locale routing** (`i18n/request.ts:14,27-30`); plugin registered in `next.config.mjs` (`createNextIntlPlugin("./src/i18n/request.ts")`).
- Messages: one JSON per namespace in `messages/en/<ns>.json` (21 files). `loadMessages` reads the directory and merges to `{ <ns>: {...} }` (`request.ts:19-25`), so a feature adds a namespace without touching shared code.
- Use `useTranslations("<ns>")` in client code (used across `app/` and `components/`); `getLocale/getMessages` only in the layout.
- Adoption is **partial**: lists, agents list/editor tabs, settings, run status/trace use messages; `/`, `/onboarding`, `/agents/:id` page chrome, the PR detail page and its header/tabs, `DiffTab`, `FindingsTab`, `ReviewRunAccordion` still contain literal English (`OverviewTab` itself keeps only the "Description" label literal; `IntentPanel`, `BlastRadiusPanel` and `PriorPrs` use the `prIntent` and `blast` namespaces). Several namespaces (`ci`, `memory`, …) are for screens not in this starter. `validation` holds the shared inline form-validation messages (pattern: [specs/pages.md → Forms](../specs/pages.md#forms--inline-validation)). New user-facing strings must go to messages (see [../CLAUDE.md](../CLAUDE.md) conventions).

## Design system (`@devdigest/ui`)

- Vendored at `src/vendor/ui`, aliased in `tsconfig.json` and `vitest.config.ts`. Import rule: [../CLAUDE.md](../CLAUDE.md) Conventions. Catalogue, tokens, theming and the showcase: [../src/vendor/ui/README.md](../src/vendor/ui/README.md).
- `vendor/ui/styles.css` also pulls in Tailwind.
- The shell comes from the DS (`AppFrame`, `Sidebar`, `CommandPalette`, `ShortcutsHelp`); route/shortcut config is `vendor/ui/nav.ts` (`NAV`, `SETTINGS_ITEM`, `SETTINGS_SECTIONS`, `SHORTCUTS`). Adding a nav item or settings section is a change in the vendor package, not in `app/`.

## Component-folder convention

The rule itself is in [../CLAUDE.md](../CLAUDE.md) Conventions. Page-level shared bits (`constants.ts`, `helpers.ts`, `styles.ts` in `repos/[repoId]/pulls/`) sit next to `page.tsx`.

Why:

- **Thin pages.** `page.tsx` handles route params, data hooks and the loading/error/empty switch; markup and logic live in the folder. Very thin pages (`agents`, `settings`) just return the view.
- **Colocation + private folders.** `_components` (underscore) opts the folder out of routing in the App Router, so views sit beside the route that owns them; promote to `src/components/` only when a second route needs it (`app-shell`, `diff-viewer`, `page-shell`, `repo-not-found`, `mermaid-diagram`).
- **Separation of concerns inside a component.** `constants.ts` holds magic values, i18n keys and grid templates; `helpers.ts` stays pure and unit-testable; `styles.ts` uses no CSS modules, so theming stays in the token layer.
- **Barrels.** `index.ts` is the only import surface of a component folder, so internals can be reshuffled.
- Tests sit next to the component (vitest + jsdom + RTL, `fetch` mocked; see [../../TESTING.md](../../TESTING.md)).

Not every folder follows this yet (e.g. `AddRepoView`, `AgentCard`'s delete button and `ReviewRunAccordion` use inline style objects / inline constants instead of `styles.ts` / `constants.ts`); treat the convention as the target for new code.

## Open items (code vs. intent)

- Hooks with no consumer: `useContextFiles`, `useReindexContext` (`core.ts:123,131`).
- `Showcase.tsx:2` still mentions a `/showcase` route that does not exist.
