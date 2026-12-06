<!-- planner-plan -->
# Plan — Onboarding Tour (per-repo onboarding generator)
Spec: specs/onboarding-tour.md (SPEC-02)

## Coverage

| AC / EC / NFR ID | Tasks | Test |
|---|---|---|
| AC-001 | T-013, T-016 | `OnboardingTourView.test.tsx` "renders title" |
| AC-002 | T-016 | view test "five cards in order" |
| AC-003 | T-016 | view test "subtitle with files_indexed + relative time" |
| AC-004 | T-016 | `TourToc.test.tsx` "one link per section" |
| AC-005 | T-016 | `TourToc.test.tsx` "click sets hash + scrollIntoView" |
| AC-006 | T-016 | view test "initial hash scrolls after render" |
| AC-007 | T-016 | `TourToc.test.tsx` (IntersectionObserver stub) |
| AC-008 | T-016 | `SectionCard.test.tsx` "toggles aria-expanded" |
| AC-009 | T-016 | `SectionCard.test.tsx` "expanded by default" |
| AC-010 | T-016 | view test "skeleton while loading" |
| AC-011 | T-016 | view test "error + Retry refetches" |
| AC-012 | T-007, T-016 | it-test 404; view test "not found" |
| AC-013 | T-016 | view test "empty section text" |
| AC-020 | T-016 | view test "empty state + Generate" |
| AC-021 | T-007, T-009, T-013 | it-test "POST 202 jobId" |
| AC-022 | T-007 | `onboarding.test.ts` "second start → 409 generation_active" |
| AC-023 | T-005, T-007 | `onboarding.test.ts` "not cloned / files_indexed 0 → 409 not_indexed" |
| AC-024 | T-016 | view test "files_indexed 0 disables + Index link" |
| AC-025 | T-013, T-016 | hook/view test "refetchInterval 2000 while active, busy label" |
| AC-026 | T-016 | view test "previous tour stays during regenerate" |
| AC-027 | T-006, T-007 | it-test "succeeded job replaces row with meta" |
| AC-028 | T-013, T-016 | view test "status succeeded → new tour, polling off" |
| AC-029 | T-006, T-007 | `onboarding.test.ts` "LLM throws → upsert not called" |
| AC-030 | T-016 | view test "failed banner + Retry posts" |
| AC-031 | T-007 | `onboarding.test.ts` "llm() rejects → llm_failed" |
| AC-032 | T-003, T-007 | `onboarding-helpers.test.ts` "timeout prefix → timeout"; service "deadline passed → no write" |
| AC-033 | T-004 | `onboarding-helpers.test.ts` "stale running → interrupted" |
| AC-034 | T-004, T-007 | `onboarding.test.ts` "all empty → empty_result, no write" |
| AC-035 | T-007 | `onboarding.test.ts` "completeStructured called once with maxRetries 0"; enqueue retries 0 |
| AC-036 | T-007, T-009 | `onboarding.test.ts` "uses resolveModel('onboarding') result" |
| AC-037 | T-016 | view test "sha mismatch banner" |
| AC-038 | T-016 | view test "partial notice" |
| AC-040 | T-016 | `TourMarkdown.test.tsx` "inline code → chip" |
| AC-041 | T-016 | `ArchitectureSection.test.tsx` (MermaidDiagram mocked) |
| AC-042 | T-004, T-016 | helpers test "21 nodes → diagram null"; section test "null → no diagram" |
| AC-043 | T-001, T-004 | helpers test "summary clipped to 1500" |
| AC-050 | T-016 | `FileList.test.tsx` |
| AC-051 | T-016 | `ReadingPath.test.tsx` |
| AC-052 | T-004, T-007 | helpers test "unindexed path dropped" |
| AC-053 | T-004, T-007 | helpers test "prompt contains top files + chains" |
| AC-054 | T-016 | `FileList.test.tsx` "href = blob at indexed_sha, target _blank" |
| AC-055 | T-001, T-004 | helpers test "reason clipped to 160" |
| AC-056 | T-016 | `FileList.test.tsx` "title + aria-label = full path" |
| AC-060 | T-005 | `onboarding-setup-sources.test.ts` (tmp dir) |
| AC-061 | T-016 | `RunSteps.test.tsx` |
| AC-062 | T-004 | helpers test "source not read → dropped" |
| AC-063 | T-004 | helpers test "pnpm dev with no dev script → dropped" |
| AC-064 | T-016 | `RunSteps.test.tsx` "writes clipboard, Copied for 2 s" (fake timers) |
| AC-065 | T-016 | `RunSteps.test.tsx` "rejecting clipboard → error toast" |
| AC-066 | T-005, T-007 | No test: nothing in the plan spawns a process; review check `grep -rn "child_process\|execa\|spawn" server/src/modules/onboarding` → 0 hits |
| AC-067 | T-007, T-016 | view test "setup_sources [] → no-setup text" |
| AC-070 | T-004, T-016 | helpers test "title 80 / why 160 / paths ≤3"; `FirstTasks.test.tsx` |
| AC-071 | T-005, T-004, T-007 | setup-sources test "TODO lines collected"; helpers prompt test |
| AC-072 | T-004 | helpers test "task with no grounded path dropped" |
| AC-080 | T-016 | view test "Copy as Markdown + Download .md, no Share link" |
| AC-081 | T-015, T-016 | `onboarding-markdown.test.ts`; view test "clipboard gets markdown + success toast" |
| AC-082 | T-015, T-016 | `onboarding-markdown.test.ts` "file name sanitised" |
| AC-083 | T-016 | view test "no export controls without tour" |
| AC-090 | T-014 | nav test (existing nav/helpers test file, see T-014) |
| AC-091 | T-014 | helpers test "active key for /repos/x/onboarding-tour" |
| AC-092 | T-014 | helpers test "/onboarding not Onboarding Tour" |
| AC-093 | T-014 | palette test if one exists, else manual check (T-014) |
| AC-100 | T-004 | helpers test "every repo text inside <untrusted> + DATA_GUARD in system" |
| AC-101 | T-016 | `TourMarkdown.test.tsx` "`<img onerror>` not rendered" |
| AC-102 | T-016 | `TourMarkdown.test.tsx` "`javascript:` link → plain text" |
| AC-103 | T-004 | helpers test "`/etc/x`, `a/../b`, NUL rejected" |
| AC-104 | T-004, T-007 | helpers test "docs in path order, last truncated at 16 000" |
| EC-01 | T-007, T-016 | = AC-023/024 tests |
| EC-02 | T-007, T-016 | = AC-038 test; service allows partial index |
| EC-03 | T-016 | = AC-037 test |
| EC-04 | T-007 | = AC-022 test (+ in-process `starting` set) |
| EC-05 | T-004 | = AC-033 test |
| EC-06 | T-004, T-007 | = AC-052/062/063/072/034 tests |
| EC-07 | T-004, T-016 | = AC-042 tests |
| EC-08 | T-005, T-016 | = AC-067 test |
| EC-09 | T-005, T-004 | setup-sources test "one level below, cap 20"; helpers test "script checked against the cited package.json" |
| EC-10 | T-004 | = AC-104 test |
| EC-11 | T-004, T-016 | = AC-055/056 tests |
| EC-12 | T-007, T-016 | = AC-012 tests (cascade is existing FK, `server/src/db/schema/context.ts:121-123`) |
| EC-13 | T-016 | = AC-065 test |
| EC-14 | T-004 | = AC-100/063 tests; residual risk accepted by spec |
| EC-15 | T-015 | = AC-082 test (`a/b` and unicode) |
| EC-16 | T-016 | No test: accepted behaviour (cards remount expanded on new data) |
| EC-17 | T-007 | = AC-031 test (Q-02 default: single `llm_failed`) |
| NFR-01 | T-006, T-007 | it-test asserts GET uses no git/llm (mocks throw if called); p95 not measured in CI (manual) |
| NFR-02 | T-003, T-007 | covered by AC-032/035/060/104 tests |
| NFR-03 | T-009 | No new test: routes register on the existing loopback app; no exec (AC-066 grep) |
| NFR-04 | T-016 | `SectionCard`/`RunSteps`/`TourToc` tests query by role + name |
| NFR-05 | T-012 | `pnpm typecheck` + tests render through `IntlWrapper` with `onboarding` namespace |
| NFR-06 | T-006, T-007 | it-test reads `jobs.payload` → `model`, `dropped` present |
| NFR-07 | T-006, T-007 | = AC-029 test; single-statement upsert |

## Context

Verified in this run (read with a tool):

- Spec status `approved`: `specs/onboarding-tour.md:4` "Status: approved".
- Old contract to replace: `server/src/vendor/shared/contracts/knowledge.ts:28-47` (`OnboardingLink`, `OnboardingSection`, `Onboarding`); identical block in `client/src/vendor/shared/contracts/knowledge.ts:28-47`. No server code uses it: `Grep "onboarding" server/src` hits only the schema, migrations, prompt, contract, feature-model registry and comments.
- DB table already exists: `server/src/db/schema/context.ts:120-126` `onboarding` — `repoId` PK with `onDelete: 'cascade'`, `json: jsonb('json').notNull()`, `generatedAt … defaultNow()`. No schema change needed (C-04).
- `jobs` table: `server/src/db/schema/ops.ts:6-27` — `kind`, `payload jsonb`, `status enum ['queued','running','done','failed']`, `startedAt`, `finishedAt`, `error text`. There is no result column, so NFR-06 extras go into `payload` (see Design).
- JobRunner: `server/src/platform/jobs.ts:16` "`JobHandler = (payload, ctx: { jobId }) => Promise<void>`"; `:25-30` `EnqueueOptions { retries, timeoutMs }`; `:82` `withTimeout(handler(...), timeoutMs)` — the timeout rejects but does **not** cancel the handler; `:103-110` failure stores `error: (err as Error).message`.
- `TimeoutError` message: `server/src/platform/resilience.ts:8` "`Operation timed out after ${ms}ms`".
- Conventions job pattern (IN-12), the template for this module:
  - routes wiring with narrow deps + `registerScanJobHandler()` in plugin setup: `server/src/modules/conventions/routes.ts:22-30`.
  - `202` + jobId: `routes.ts:37-46`; service `startScan` with in-process `starting` set, `latestScanJob`, `isActiveJob`, `enqueue(..., { retries: 0, timeoutMs })`, `job.done.catch(() => {})`: `service.ts:89-108`.
  - LLM call through `resolveModel` + `llm(provider)` + `completeStructured`, errors re-thrown as `${SCAN_ERRORS.llm_failed}: …`: `service.ts:134-147`.
  - constants `SCAN_TIMEOUT_MS = 180_000`, `RUNNING_GRACE_MS = 30_000`, `QUEUED_STALE_MS = 10 * 60_000`, `INTERRUPTED_ERROR`, `TIMEOUT_ERROR_PREFIX`: `constants.ts:17-39`.
  - `isStaleJob` / `isActiveJob` / `scanErrorCode` / `toScanState`: `helpers.ts:80-116`.
  - GitHub blob URL with per-segment `encodeURIComponent`: `helpers.ts:30-43`.
  - `DATA_GUARD` text and `wrapUntrusted` from `platform/prompt.js`: `helpers.ts:9,252-257,263-265`.
  - `latestScanJob` query on `jobs` by kind + `payload->>'repoId'`: `repository.ts:151-165`; `getRepo` with `lastIndexedSha || null`: `repository.ts:38-51`.
- `completeStructured` reprompts on error by default: `server/src/adapters/llm/openai.ts:90` and `anthropic.ts:92` "`const maxRetries = req.maxRetries ?? 2`"; `StructuredRequest.maxRetries` exists: `server/src/vendor/shared/adapters.ts:55-63`. Conventions does not pass it (`conventions/service.ts:138-143`), so AC-035 needs an explicit `maxRetries: 0`.
- Feature model resolution: `server/src/platform/container.ts:257-259` `resolveFeatureModel(workspaceId, id)`; `server/src/modules/settings/feature-models.ts:50-57` "workspace override, else registry default"; `onboarding` is a registered feature id (`server/src/vendor/shared/contracts/platform.ts:16,46-48`, from the grep hit list).
- Repo-intel facade (C-07): `server/src/modules/repo-intel/types.ts:150` `getIndexState`, `:155` `getFileRank(repoId, paths)`, `:172-177` `getTopFilesByRank`, `getCriticalPaths`. `getIndexState` synthesises `status: 'degraded', filesIndexed: 0, lastIndexedSha: ''` when no row: `repo-intel/service.ts:197-213`. `getTopFilesByRank` drops tests/configs and over-fetches `max(n*10, 100)`: `service.ts:679-696`. `getCriticalPaths` returns chains from the 5 top roots: `service.ts:703-746`. `file_rank` has one row per indexed file ("nodes are indexed files", `repo-intel/pipeline/rank.ts:9`; written from `walk.files` in `pipeline/full.ts:229-231`), so "file of the repo's index" = a `file_rank` row; `getFileRank` returns rows only for paths present (`repo-intel/repository.ts:448-454`). `MAX_INDEXED_FILES = 5000` (`repo-intel/constants.ts:42`).
- Project-context discovery (AC-104): `container.projectContextService` (`container.ts:198-205`) exposes `list(workspaceId, repoId)` → docs `{ path, type, tokens }` sorted by path, `reason: 'not_cloned'` when no clone (`project-context/service.ts:43-57`) and `content(workspaceId, repoId, path)` (`:59-74`). Its tokenizer slice has `count` and `head(text, max)` (`project-context/types.ts:6-9`). `discovery.ts:10-12` documents the precedent "Application-layer fs access without a port, like `repo-intel/pipeline/walk.ts`".
- Contained clone reads: `server/src/platform/contained-read.ts:18-37` `readContainedFile(cloneRoot, rel, { maxBytes })` → `null` for escape/missing/too big; rejects absolute and NUL (`:24`). `GitClient.clonePathFor` on the port: `server/src/vendor/shared/adapters.ts:244`.
- Prompt template loader: `server/src/platform/prompts.ts:40` `renderPrompt(name, vars)`; current `server/src/prompts/onboarding.system.md:3-9` asks for `{{sections}}` with `body`/`links` — the old shape, so it must be rewritten; `:42` has `{{language}}`.
- Module registry: `server/src/modules/index.ts:30-45`.
- Client Mermaid: `client/src/components/mermaid-diagram/MermaidDiagram.tsx:22` `MermaidDiagram({ chart })` validates with `mermaid.parse(..., { suppressErrors: true })` and renders `null` when invalid (`:39-44,59`); `securityLevel: "strict"` (`:37`).
- Insights applied: route schema failures are 422, so 409 codes come from the service (`server/INSIGHTS.md:14`); `safeParse` + plain `Error` for response guards (`server/INSIGHTS.md:34`); `last_indexed_sha = ''` placeholder (`server/INSIGHTS.md:20`); client `import type` only from `@devdigest/shared` (`client/INSIGHTS.md:30`); no local toast for mutation errors (`client/INSIGHTS.md:17`); `retryLabel` with `ErrorState` (`client/INSIGHTS.md:18`); `!` on indexed values in tests (`client/INSIGHTS.md:22`); depcruise climb-out trap (`client/INSIGHTS.md:10`).

Inferred / not re-read in this run (the spec's IN-08 cites them; the implementer must open them first, see T-013, T-014, T-016):

- `client/src/vendor/ui/nav.ts:23-27` (WORKSPACE nav items), `client/src/components/app-shell/helpers.ts:29` (active-key matcher), `client/src/app/onboarding/page.tsx` (the add-repo route), `client/src/lib/hooks/conventions.ts:16,29` (poll pattern), `ConventionsBody.tsx:60-91` (page states), `client/src/lib/github-urls.ts:24-31` (blob links), `client/messages/en/onboarding.json`, `client/messages/en/shell.json`.
- react-markdown API (`skipHtml`, `components`, `urlTransform`): Context7 was not available in this run; verify against `client/package.json`'s react-markdown version before T-016.

## Constraints

- Onion rules (`onion-architecture` skill): handlers do schema → `getContext` → one service call; SQL only in `modules/onboarding/repository.ts`; the service takes narrow `deps`; `llm` passed lazily; no import of another module's `service.ts`/`repository.ts`/`routes.ts` or `helpers.ts` — only `constants.ts`/`types.ts` (rule 5). Project-context and repo-intel are reached through Container getters.
- No schema change → no migration. If one turns out to be needed, edit `server/src/db/schema/*.ts` and run `pnpm db:generate`; never hand-write SQL (root `CLAUDE.md` Protected files).
- No new dependency is planned. react-markdown and mermaid are already in the client stack (`client/CLAUDE.md:18`).
- Contract change in `server/src/vendor/shared` must be mirrored into `client/src/vendor/shared`; `reviewer-core` and `mcp/` do not import the old names (spec C-03) — verify with grep in T-001.
- Client imports only types from `@devdigest/shared`; limits (1500/160/80) mirrored as client constants only if needed for display.
- All UI strings in `client/messages/en/onboarding.json` and `shell.json` (NFR-05).
- API stays loopback/unauthenticated; nothing executes repo content (NFR-03, AC-066).

## Assumptions

- **A-01 (Q-01 default)** Tour language is English: the prompt's `{{language}}` is rendered as `English`.
- **A-02 (Q-02 default)** A missing provider key fails as `llm_failed`; the error text keeps the provider's `ConfigError` message.
- **A-03** List minimums in AC-050 (3), AC-051 (3), AC-070 (3) are prompt targets, not enforced: after grounding a section may hold fewer items; zero items → AC-013 text. C-03 only fixes maxima.
- **A-04** Over-long LLM text is clipped, not dropped: summary to 1 500 chars, reasons/why to 160, titles to 80 (ellipsis `…` inside the limit). Lists are cut to their maxima. The LLM output schema (`OnboardingTourDraft`) is lenient; the stored tour is checked with the strict `OnboardingTour` via `safeParse`.
- **A-05** NFR-06 extras (`model`, `dropped` per section, `setup_sources` count) are merged into `jobs.payload` by the onboarding repository (no new column). Duration = `finished_at - started_at`.
- **A-06** "No clone on disk" is not visible in C-01 (NFR-01 forbids fs calls in GET). The page disables generation only on `index.files_indexed === 0`; a repo indexed but without a clone gets `409 not_indexed` from POST, shown by the global mutation toast.
- **A-07** Low-rank first-task candidates = the last 15 paths of `repoIntel.getTopFilesByRank(repoId, files_indexed)` (junk-filtered, existing method, no facade change).
- **A-08** The stale thresholds and timeout are imported from `modules/conventions/constants.ts` (allowed cross-module import) so they stay equal to the convention scan's (AC-033 "the stale thresholds used by convention scans").
- **A-09** The repo name/owner for the title, GitHub links and download name come from the client's existing repo data hook (the one the PR pages use); C-01 does not carry them.
- **A-10** The TODO/FIXME scan (AC-071) reads only the files already read for the prompt (setup sources + docs), max 30 lines, each ≤ 200 chars.

## Open questions

- [NEEDS CLARIFICATION: AC-024 "a link to start indexing" — which target? No client indexing control was verified in this run. Default: a link to the repo's PR list page `/repos/:repoId/pulls`, where the implementer confirms an index/resync control exists (`grep -rn "resync" client/src/lib/hooks`); if none exists the link text points the user there. Decides: user.]
- [NEEDS CLARIFICATION: AC-033 + AC-032 — `withTimeout` does not cancel the handler (`server/src/platform/jobs.ts:82`), so a 181 s LLM call could still write a tour after the job was marked `timeout`. The plan adds a deadline check before the upsert (service compares `now()` with `start + ONBOARDING_TIMEOUT_MS`); confirm this is acceptable rather than threading an `AbortSignal` through the LLM port.]
- [NEEDS CLARIFICATION: AC-093 — the command palette's source file was not located in this run; T-014 finds it by `grep -rn "Go to" client/src`. If the palette is generated from `nav.ts`, no extra change is needed.]
- Q-01, Q-02 of the spec: taken with defaults A-01, A-02 (non-blocking per spec).

## Design

### Shared

- **Contract changes** (`server/src/vendor/shared/contracts/knowledge.ts`, replacing lines 28-47; mirror byte-identical block into `client/src/vendor/shared/contracts/knowledge.ts`):

```ts
// ---- Onboarding ----
export const ONBOARDING_LIMITS = {
  summaryMax: 1500, reasonMax: 160, titleMax: 80,
  criticalPathsMax: 8, runStepsMax: 12, readingPathMax: 10, firstTasksMax: 5, taskPathsMax: 3,
} as const;
const L = ONBOARDING_LIMITS;
export const OnboardingFileItem = z.object({ path: z.string().min(1), reason: z.string().max(L.reasonMax) });
export const OnboardingRunStep = z.object({ command: z.string().min(1), source_path: z.string().min(1) });
export const OnboardingFirstTask = z.object({
  title: z.string().min(1).max(L.titleMax),
  why: z.string().max(L.reasonMax),
  paths: z.array(z.string().min(1)).min(1).max(L.taskPathsMax),
});
export const OnboardingTour = z.object({
  architecture: z.object({ summary: z.string().max(L.summaryMax), diagram: z.string().nullable() }),
  critical_paths: z.array(OnboardingFileItem).max(L.criticalPathsMax),
  run_steps: z.array(OnboardingRunStep).max(L.runStepsMax),
  reading_path: z.array(OnboardingFileItem).max(L.readingPathMax),
  first_tasks: z.array(OnboardingFirstTask).max(L.firstTasksMax),
  meta: z.object({
    indexed_sha: z.string().nullable(),
    files_indexed: z.number().int(),
    index_status: z.enum(['full', 'partial', 'degraded', 'failed']),
    model: z.string(),
    generated_at: z.string(),
    setup_sources: z.array(z.string()),
  }),
});
export const OnboardingErrorCode = z.enum(['not_indexed', 'llm_failed', 'empty_result', 'timeout', 'interrupted', 'unknown']);
export const OnboardingGenerationState = z.object({
  status: z.enum(['queued', 'running', 'succeeded', 'failed']),
  error_code: OnboardingErrorCode.nullable(),
  error: z.string().nullable(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
});
export const OnboardingResponse = z.object({
  tour: OnboardingTour.nullable(),
  generation: OnboardingGenerationState.nullable(),
  index: z.object({
    last_indexed_sha: z.string().nullable(),
    files_indexed: z.number().int(),
    status: z.enum(['full', 'partial', 'degraded', 'failed']),
  }),
});
export const OnboardingConflictCode = z.enum(['generation_active', 'not_indexed']);
// + `export type X = z.infer<typeof X>` for each
```

  `meta.indexed_sha` is nullable (deviation from C-03's implied string, see Deviations) because `last_indexed_sha` can be the `''` placeholder. Update the header comment at `knowledge.ts:4` only if it names the removed types. `reviewer-core` / `mcp`: no import of these names (checked in T-001); they compile unchanged.

- **API:**
  - `GET /repos/:repoId/onboarding` → `200 OnboardingResponse`; `404 not_found` (unknown repo / other workspace). No LLM/GitHub/fs calls (NFR-01): reads `onboarding`, latest `jobs` row, and `repoIntel.getIndexState` (DB only).
  - `POST /repos/:repoId/onboarding/generate` (no body) → `202 { jobId: string }`; `409` with envelope `code: 'generation_active' | 'not_indexed'`; `404` unknown repo. 409s are thrown from the service as `AppError(code, message, 409)` (not `ConflictError`, whose code is generic) so the envelope `code` matches C-02.
- **Data model:** none. `onboarding` row = `{ repoId, json: OnboardingTour, generatedAt }`, written by one `INSERT … ON CONFLICT (repo_id) DO UPDATE` (atomic, NFR-07). Jobs kind `onboarding.generate`, `payload { workspaceId, repoId }`, extended after the LLM call with `{ model, dropped: { critical_paths, run_steps, reading_path, first_tasks, diagram } }`.
- **Integration:** both sides depend only on the zod block above and the two routes. After T-001/T-002 land, Backend (T-003…T-011) and Frontend (T-012…T-017) can be built in parallel from this section alone; the client tests mock `fetch` with `OnboardingResponse` fixtures.

### Backend

- **Affected files:**
  - `server/src/vendor/shared/contracts/knowledge.ts` — modify: contract (T-001).
  - `server/src/modules/onboarding/constants.ts` — create: job kind, limits, budgets, error messages.
  - `server/src/modules/onboarding/types.ts` — create: `OnboardingTourDraft` (lenient LLM schema), deps interfaces.
  - `server/src/modules/onboarding/helpers.ts` — create: pure grounding, path safety, clipping, mermaid node count, state mapping, prompt assembly.
  - `server/src/modules/onboarding/setup-sources.ts` — create: list + contained read of setup files, `isCloned`, TODO scan (fs, application layer, precedent `project-context/discovery.ts:10-12`).
  - `server/src/modules/onboarding/repository.ts` — create: repo lookup, tour read/upsert, latest job, job stats.
  - `server/src/modules/onboarding/service.ts` — create: `get`, `startGeneration`, `runGeneration`, `registerJobHandler`.
  - `server/src/modules/onboarding/routes.ts` — create: two routes + wiring.
  - `server/src/modules/index.ts` — modify: register `onboarding`.
  - `server/src/prompts/onboarding.system.md` — modify: new output shape and rules.
- **Deps** (`types.ts`):

```ts
export interface OnboardingDeps {
  repo: OnboardingRepository;
  repoIntel: Pick<RepoIntel, 'getIndexState' | 'getTopFilesByRank' | 'getCriticalPaths' | 'getFileRank'>;
  projectDocs: { list(ws: string, repoId: string): Promise<ProjectDocList>; content(ws: string, repoId: string, path: string): Promise<ProjectDocContent> };
  clonePathFor: (repo: { owner: string; name: string }) => string;
  tokenizer: { count(t: string): number; head(t: string, max: number): string };
  llm: (provider: Provider) => Promise<LLMProvider>;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  jobs: Pick<JobRunner, 'enqueue' | 'register'>;
  now?: () => Date;
}
```

  Wired in `routes.ts` plugin setup like `conventions/routes.ts:22-30`: `projectDocs: container.projectContextService`, `clonePathFor: (r) => container.git.clonePathFor(r)`, `resolveModel: (ws) => container.resolveFeatureModel(ws, 'onboarding')`, `llm: (p) => container.llm(p)`, `repo: new OnboardingRepository(container.db)` (same pattern as conventions; see the open question in `server/INSIGHTS.md:54`).

- **Flow (`runGeneration`):**

```mermaid
flowchart TD
  A[job start: deadline = now + 180 s] --> B[requireRepo + getIndexState]
  B -->|files_indexed 0| X1[throw not_indexed]
  B --> C[setup sources: list root + 1 level, read ≤20 contained]
  C --> D[docs: projectDocs.list + README, path order, 16k token budget]
  D --> E[candidates: getTopFilesByRank 20, getCriticalPaths, low-rank 15, TODO lines]
  E --> F[one completeStructured, maxRetries 0]
  F -->|throws / bad schema| X2[throw llm_failed]
  F --> G[ground: safe path, getFileRank set, setup source set, package scripts, clip, mermaid ≤20 nodes]
  G -->|all 5 sections empty| X3[throw empty_result]
  G --> H[safeParse OnboardingTour]
  H --> I{now > deadline?}
  I -->|yes| X4[throw timeout, no write]
  I -->|no| J[upsert onboarding row + record job stats]
```

  Details:
  - Setup sources (AC-060): `readdir` root (no symlinks); match names `README*`, `CONTRIBUTING*`, `package.json`, `Makefile`, `docker-compose*.y?(a)ml`, `compose*.y?(a)ml`, `.env.example`, `.nvmrc`, `.tool-versions`, lockfile names; then each non-excluded first-level directory (skip `.git`, `node_modules`) for `package.json` and `README*`. Sorted by path, cap 20. Lockfiles are recorded as present but not sent in full (only name; content `≤ 0` chars) — they only tell the package manager. Each read through `readContainedFile(root, rel, { maxBytes: 200_000 })` and capped to 12 000 chars in the prompt.
  - Path safety (AC-103) in `helpers.isSafeRepoPath(p)`: reject empty, leading `/` or drive letter, any `..` segment, `\0`, backslash.
  - Grounding (AC-052): collect every LLM path, keep safe ones, one `repoIntel.getFileRank(repoId, paths)` → `Set` of indexed paths; filter critical/reading/task paths. Tasks with 0 paths dropped (AC-072). Run steps (AC-062/063): `source_path ∈ setupSources`; regex `^(npm run|pnpm run|pnpm|yarn|bun run)\s+([\w:.-]+)` → script must be a key of `JSON.parse(cited package.json).scripts`; `pnpm`/`yarn` built-ins (`install`, `i`, `add`, `dlx`, `exec`, `--version` …) are not scripts — list `PM_BUILTINS` in constants. Unparseable `package.json` → drop script steps citing it.
  - Mermaid (AC-042): `helpers.mermaidNodeCount(src)` counts distinct node ids from `id[`, `id(`, `id{`, and edge endpoints; > 20 or not starting with `flowchart|graph` → `diagram: null`. The client validator remains the final gate (AC-041).
  - Errors: `ONBOARDING_ERRORS = { not_indexed, llm_failed, empty_result }` message prefixes; `generationErrorCode(error)` mirrors `conventions/helpers.ts:94-102` (+ `timeout` via `TIMEOUT_ERROR_PREFIX`, `interrupted` via `INTERRUPTED_ERROR`). `toGenerationState` maps `done → succeeded` and stale jobs → `failed/interrupted` with the conventions thresholds (A-08).
  - Prompt (AC-100, AC-104): system = rendered `onboarding.system.md` (`{{language}}` = English) + `DATA_GUARD` text; user = blocks `wrapUntrusted('setup:<path>', …)`, `wrapUntrusted('doc:<path>', …)`, `wrapUntrusted('candidates', …)` (top files, chains `a → b → c`, low-rank files, TODO lines). Label sanitiser as `conventions/helpers.ts:257`. Docs: `projectDocs.list` docs (+ root `README*` if not listed) sorted by path; add `content` while the running token sum ≤ 16 000; the first doc that does not fit is cut with `tokenizer.head(content, remaining)` and the loop stops.
  - `startGeneration` (AC-021-023): `requireRepo` (404), in-process `starting` set and `latestGenerationJob` + `isActiveJob` → `409 generation_active`; `getIndexState.filesIndexed === 0` or `!isCloned(clonePathFor(repo))` → `409 not_indexed`; `enqueue(ws, 'onboarding.generate', payload, { retries: 0, timeoutMs: 180_000 })`; `job.done.catch(() => {})`.
  - `get` (C-01): `requireRepo`, `Promise.all([repo.getTour, repo.latestGenerationJob, repoIntel.getIndexState])`; `tour` = `OnboardingTour.safeParse(row.json)` → `null` if invalid (old/foreign data); `index.last_indexed_sha = state.lastIndexedSha || null`.

### Frontend

- **Affected files** (all under `client/`):
  - `src/vendor/shared/contracts/knowledge.ts` — modify: mirror (T-002).
  - `messages/en/onboarding.json` — modify: replace content (incl. `generate.body`) with the page strings; `messages/en/shell.json` — modify: nav label + palette label.
  - `src/lib/hooks/onboarding.ts` — create: `useOnboarding(repoId)` (`queryKey: ["onboarding", repoId]`, `refetchInterval: (q) => active(q.state.data) ? 2000 : false`), `useGenerateOnboarding(repoId)` (POST, `onSuccess` invalidates the key). `src/lib/hooks/index.ts` — modify: re-export.
  - `src/vendor/ui/nav.ts` — modify: WORKSPACE item "Onboarding Tour" after "Pull Requests" → `/repos/:repoId/onboarding-tour`.
  - `src/components/app-shell/helpers.ts` — modify: active key matches `/repos/<id>/onboarding-tour`, never `/onboarding` (AC-091/092).
  - command palette file — modify (located in T-014): "Go to Onboarding Tour".
  - `src/lib/onboarding-markdown.ts` (+ `.test.ts`) — create: `toOnboardingMarkdown(tour, repoName)` (C-05) and `onboardingFileName(repoName)` (`/[^A-Za-z0-9._-]/g → "-"`, AC-082). In `src/lib/` because it is a pure util (client-layout table 1); one consumer, but it is non-UI logic with its own test — kept out of the component (see Deviations: none, `lib/` allows purpose-named utils).
  - `src/app/repos/[repoId]/onboarding-tour/page.tsx` — create: Server Component, renders `<OnboardingTourView />`.
  - `src/app/repos/[repoId]/onboarding-tour/constants.ts` — create: `SECTION_IDS = ["architecture","critical-paths","run-locally","reading-path","first-tasks"]`, i18n keys, `POLL_MS = 2000`, `COPIED_MS = 2000`.
  - `src/app/repos/[repoId]/onboarding-tour/_components/<Name>/{<Name>.tsx,index.ts,styles.ts,<Name>.test.tsx}` — create:
    - `OnboardingTourView` ("use client"): params, `useOnboarding`, repo lookup (A-09), state switch (skeleton / error+Retry with `retryLabel` / not-found / empty / tour), banners, header, TOC + cards; scrolls to `location.hash` after first tour render (AC-006).
    - `TourHeader`: title, subtitle (AC-003), Regenerate/Generate button (busy labels AC-025), export controls (AC-080/081/082, hidden without tour AC-083). Success toast on copy; clipboard failure → error toast (AC-065, not a mutation so a local toast is correct).
    - `TourBanners`: generation failed (AC-030), outdated sha (AC-037, `sha.slice(0,7)`), partial index (AC-038), not indexed (AC-024).
    - `TourToc` + `useActiveSection.ts`: `<nav aria-label>` list, click → `scrollIntoView` + `history.replaceState(null, "", "#id")` (AC-005), IntersectionObserver → current (AC-007).
    - `SectionCard`: header button with `aria-expanded`/`aria-controls`, `id` = section id, decorative icon `aria-hidden`, body or "Nothing grounded for this section" (AC-008/009/013).
    - `TourMarkdown`: react-markdown, `skipHtml`, `components.code` → chip, `components.a` → `<a target=_blank rel=noreferrer>` only for `http(s):`, else text (AC-040/101/102).
    - `ArchitectureSection`: summary + `MermaidDiagram` from `@/components/mermaid-diagram` (diagram region labelled by the summary, NFR-04).
    - `FileList` (critical paths: icon, truncated path with `title` + `aria-label`, reason, "Open" link to GitHub blob at `meta.indexed_sha`; uses the blob helper in `src/lib/github-urls.ts`), `ReadingPath` (numbered), `RunSteps` (number, `<code>`, source path, copy button `aria-label="Copy command n"`, "Copied" 2 s, AC-067 text when `meta.setup_sources` is empty), `FirstTasks` (title, why, ≤3 path links).
    - `TourSkeleton`, `TourEmptyState` (lists the five sections + Generate).
- **UI:** route `/repos/:repoId/onboarding-tour`. Loading → `TourSkeleton`; error → `ErrorState` + Retry (`refetch`); repo unknown (404 `ApiError`) → the existing not-found state used by sibling repo pages; no tour + no active job → `TourEmptyState`; active job → busy button + polling; tour → TOC + cards. Query key `["onboarding", repoId]`.

## Tasks

1. **T-001** [shared] Replace the Onboarding block with the C-03/C-01/C-02 schemas from Design → Shared.
   - Files: `server/src/vendor/shared/contracts/knowledge.ts`
   - Covers: AC-002, AC-027, AC-043, AC-055, AC-070, NFR-02
   - Check: `pnpm typecheck` in `server/` exits 0; `npm run typecheck` in `reviewer-core/` and `mcp/` exits 0; `Grep "OnboardingSection|OnboardingLink|\bOnboarding\b" server/src reviewer-core/src mcp/src client/src --glob '!**/vendor/shared/**'` → 0 hits.
2. **T-002** [shared] [P] Mirror the identical block into the client copy.
   - Files: `client/src/vendor/shared/contracts/knowledge.ts`
   - Covers: AC-002 (client side of C-03)
   - Check: `pnpm typecheck` in `client/` exits 0; the Onboarding block is textually identical to the server's (diff of the two sections empty).
3. **T-003** [backend] Constants + lenient LLM schema + deps types.
   - Files: `server/src/modules/onboarding/constants.ts`, `server/src/modules/onboarding/types.ts`
   - Covers: AC-032, AC-035, AC-060 (caps), AC-104 (budget), NFR-02
   - Check: `pnpm typecheck` in `server/` exits 0.
4. **T-004** [backend] Pure helpers: `isSafeRepoPath`, `groundTour` (returns tour sections + dropped counts), `clip`, `mermaidNodeCount`, `scriptOf`, `generationErrorCode`, `isActiveJob`, `toGenerationState`, `budgetDocs`, `buildOnboardingMessages`, `isEmptyTour`.
   - Files: `server/src/modules/onboarding/helpers.ts`
   - Covers: AC-033, AC-034, AC-042, AC-043, AC-052, AC-053, AC-055, AC-062, AC-063, AC-070, AC-071, AC-072, AC-100, AC-103, AC-104, EC-05, EC-06, EC-07, EC-09, EC-10, EC-11, EC-14
   - Check: `test/onboarding-helpers.test.ts` (T-010) passes.
5. **T-005** [backend] [P] Setup-source discovery and contained reads, `isCloned`, TODO/FIXME line scan.
   - Files: `server/src/modules/onboarding/setup-sources.ts`
   - Covers: AC-023 (clone check), AC-060, AC-066, AC-071, EC-08, EC-09
   - Check: `test/onboarding-setup-sources.test.ts` (T-010) passes on a tmp dir with a symlink escaping the root (not read), 25 candidate files (20 kept), nested `apps/web/package.json` (kept), `apps/web/sub/package.json` (not kept).
6. **T-006** [backend] [P] Repository: `getRepo(ws, repoId)` (owner, name; `lastIndexedSha || null`, like `conventions/repository.ts:38-51`), `getTour(repoId)`, `upsertTour(repoId, json, generatedAt)` (`onConflictDoUpdate`), `latestGenerationJob(ws, repoId)` (like `:151-165`), `recordJobStats(jobId, stats)` (`payload = payload || $stats::jsonb`).
   - Files: `server/src/modules/onboarding/repository.ts`
   - Covers: AC-027, AC-029, NFR-06, NFR-07
   - Check: `test/onboarding.it.test.ts` (T-011) passes.
7. **T-007** [backend] Service `OnboardingService(deps)`: `registerJobHandler`, `get`, `startGeneration`, `runGeneration` per the flow; `maxRetries: 0`; deadline check before upsert; record stats in success and failure paths (`try/finally` once the model is resolved).
   - Files: `server/src/modules/onboarding/service.ts`
   - Covers: AC-012, AC-021, AC-022, AC-023, AC-027, AC-029, AC-031, AC-032, AC-034, AC-035, AC-036, AC-052, AC-053, AC-066, AC-067, AC-071, AC-104, EC-01, EC-02, EC-04, EC-12, EC-17, NFR-01, NFR-06, NFR-07
   - Check: `test/onboarding.test.ts` (T-010) passes; onion checklist greps (skill §7) report no new hit.
8. **T-008** [backend] [P] Rewrite the system prompt for the C-03 shape: five keys, limits, "paths only from the candidate/indexed lists", "run steps only from setup sources with `source_path`", Mermaid rules (`flowchart`, ≤ 20 nodes, quoted labels), Markdown only, untrusted-data rule, `{{language}}`.
   - Files: `server/src/prompts/onboarding.system.md`
   - Covers: AC-041, AC-042, AC-043, AC-055, AC-100
   - Check: helpers test asserts the rendered system message contains no `{{` and contains `DATA_GUARD`.
9. **T-009** [backend] Routes + registration.
   - Files: `server/src/modules/onboarding/routes.ts`, `server/src/modules/index.ts`
   - Covers: AC-021, AC-036, NFR-03
   - Check: `pnpm typecheck` exits 0; `grep -nE "container\.(db|git|llm|repoIntel|jobs)\b" server/src/modules/onboarding/routes.ts` → hits only in plugin setup (before the first `app.get`).
10. **T-010** [backend] Unit tests.
    - Files: `server/test/onboarding-helpers.test.ts`, `server/test/onboarding-setup-sources.test.ts`, `server/test/onboarding.test.ts`
    - Covers: test rows of the Coverage table for T-004/T-005/T-007
    - Check: `pnpm exec vitest run --exclude '**/*.it.test.ts'` in `server/` exits 0.
11. **T-011** [backend] Integration test: seed repo + `repo_index_state` + `file_rank`, mock git clone dir, `MockLLMProvider` returning a fixed draft; GET before (null tour), POST 202, POST again 409 `generation_active`, `app.container.jobs.onIdle()`, GET → tour with meta; failing LLM keeps the previous row; jobs payload has `model`/`dropped`; unknown repo 404.
    - Files: `server/test/onboarding.it.test.ts`
    - Covers: AC-012, AC-021, AC-022, AC-027, AC-029, NFR-01, NFR-06
    - Check: `pnpm exec vitest run onboarding.it.test` in `server/` exits 0 (Docker).
12. **T-012** [frontend] [P] Messages: rewrite `onboarding.json` (title, subtitle, sections, empty/loading/error, banners, export, copy, toasts, not-indexed) and add nav/palette labels to `shell.json`.
    - Files: `client/messages/en/onboarding.json`, `client/messages/en/shell.json`
    - Covers: NFR-05
    - Check: `pnpm typecheck` in `client/` exits 0; no literal English strings in the new `.tsx` files (review grep `>[A-Z][a-z]+ ` in `onboarding-tour/`).
13. **T-013** [frontend] [P] Query hooks (read `src/lib/hooks/conventions.ts` first and copy its poll pattern).
    - Files: `client/src/lib/hooks/onboarding.ts`, `client/src/lib/hooks/index.ts`
    - Covers: AC-001, AC-021, AC-025, AC-028
    - Check: `pnpm typecheck` exits 0; view tests (T-017) see `fetch` called again after 2 s with fake timers while `generation.status === "running"` and not after `succeeded`.
14. **T-014** [frontend] [P] Nav item, active matcher, command palette entry (read `nav.ts`, `app-shell/helpers.ts` and the palette — `grep -rn "Go to" client/src` — first).
    - Files: `client/src/vendor/ui/nav.ts`, `client/src/components/app-shell/helpers.ts`, the palette file found by the grep, and its existing colocated test if any
    - Covers: AC-090, AC-091, AC-092, AC-093
    - Check: helpers test: `/repos/r1/onboarding-tour` → Onboarding Tour active; `/onboarding` → not; `pnpm test` exits 0.
15. **T-015** [frontend] [P] Markdown export serializer + file name.
    - Files: `client/src/lib/onboarding-markdown.ts`, `client/src/lib/onboarding-markdown.test.ts`
    - Covers: AC-081, AC-082, EC-15
    - Check: test asserts heading order of C-05, ```` ```mermaid ```` block only when diagram present, `onboardingFileName("acme/wéb app")` → `ONBOARDING-acme-w-b-app.md`.
16. **T-016** [frontend] Page, view and section components.
    - Files: `client/src/app/repos/[repoId]/onboarding-tour/page.tsx`, `client/src/app/repos/[repoId]/onboarding-tour/constants.ts`, `client/src/app/repos/[repoId]/onboarding-tour/_components/{OnboardingTourView,TourHeader,TourBanners,TourToc,SectionCard,TourMarkdown,ArchitectureSection,FileList,ReadingPath,RunSteps,FirstTasks,TourSkeleton,TourEmptyState}/` (each `Name.tsx`, `index.ts`, `styles.ts` as needed), `TourToc/useActiveSection.ts`
    - Covers: AC-001–AC-013, AC-020, AC-024–AC-026, AC-028, AC-030, AC-037, AC-038, AC-040–AC-042, AC-050, AC-051, AC-054, AC-056, AC-061, AC-064, AC-065, AC-067, AC-070, AC-080–AC-083, AC-101, AC-102, EC-16, NFR-04
    - Check: `pnpm typecheck` exits 0; depcruise (root `INSIGHTS.md:24` command with `client/.dependency-cruiser.cjs`) reports no new violation.
17. **T-017** [frontend] Component tests.
    - Files: `client/src/app/repos/[repoId]/onboarding-tour/_components/{OnboardingTourView,TourToc,SectionCard,TourMarkdown,ArchitectureSection,FileList,ReadingPath,RunSteps,FirstTasks}/<Name>.test.tsx`, fixture `client/src/test/onboarding.ts`
    - Covers: test rows of the Coverage table for T-016
    - Check: `pnpm exec vitest run onboarding` in `client/` exits 0 (substring filter, root `INSIGHTS.md:20`).

Order: T-001 → T-002 (parallel) → {T-003…T-011 backend stream} ∥ {T-012…T-017 frontend stream}. Within backend: T-003 → T-004/T-005/T-006/T-008 [P] → T-007 → T-009 → T-010 → T-011. Within frontend: T-012/T-013/T-014/T-015 [P] → T-016 → T-017.

## Test plan

### Backend

- **server-unit** `server/test/onboarding-helpers.test.ts`: happy path — a draft with valid paths/steps/tasks grounds unchanged and clips long text; edges — unindexed path dropped (AC-052), `../x` / `/etc/passwd` / `a\0b` rejected (AC-103), step citing a non-source dropped (AC-062), `pnpm dev` without `dev` script dropped while `pnpm install` kept (AC-063), task with 0 paths dropped (AC-072), all-empty → `isEmptyTour` (AC-034), 21-node diagram → null (AC-042), stale running job → `interrupted`, `Operation timed out…` → `timeout` (AC-032/033), docs budget truncates the last fitting doc (AC-104), every repo text inside `<untrusted` (AC-100).
- **server-unit** `server/test/onboarding-setup-sources.test.ts` (tmp dir via `fs.mkdtemp`): AC-060 globs, one level only, cap 20, symlink not followed, TODO lines (AC-071).
- **server-unit** `server/test/onboarding.test.ts` (service with fake deps): 409 `generation_active` / `not_indexed`, `completeStructured` called once with `maxRetries: 0` and the resolved model (AC-035/036), LLM rejects → `llm_failed` + no upsert (AC-029/031), deadline passed → no upsert.
- **server-integration** `server/test/onboarding.it.test.ts`: the route lifecycle in T-011.
- Not worth a test: the Markdown wording of the prompt file (covered only by the "no `{{`" assertion); p95 latency (NFR-01) — manual check on the seeded DB.

### Frontend

- **client** component tests per T-017, `fetch` mocked with `client/src/test/onboarding.ts` fixtures (`tourFixture`, `responseFixture({ generation, index })`); clipboard via `Object.assign(navigator, { clipboard: { writeText: vi.fn() } })`; IntersectionObserver stubbed; `MermaidDiagram` mocked (mermaid does not run in jsdom). Use `!` on indexed values (`client/INSIGHTS.md:22`).
- `client/src/lib/onboarding-markdown.test.ts` for C-05 and the file name.
- Not worth a test: styles; the skeleton's exact shape (only its presence).

### e2e

- None required by the spec. Optional follow-up: `e2e/flows/NN-onboarding-tour.flow.json` covering nav item → empty state on the seeded repo (no LLM). Not planned as a task.

## Risks

- **Late write after timeout** (likelihood medium, impact medium): `withTimeout` leaves the handler running (`server/src/platform/jobs.ts:82`). Mitigation: deadline check before upsert (T-007); open question on `AbortSignal`.
- **Strict models reject forced tool / temperature** (medium, high): `server/INSIGHTS.md:35` — Anthropic adapter forces `tool_choice`, rejected by newer models → every generation `llm_failed`. Mitigation: the default `onboarding` feature model is whatever the registry says; document in the failure banner text that the model can be changed in Settings → Models.
- **Grounding empties everything on a small index** (low, medium): `getFileRank` returns `[]` when `repoIntelEnabled` is off (`repo-intel/service.ts:459`) → all paths dropped → `empty_result`. Mitigation: `startGeneration` treats `files_indexed === 0` as `not_indexed`; note in the server spec that the feature needs repo-intel on.
- **Contract drift client/server** (medium, low): mitigated by the textual identity check in T-002.
- **Prompt injection through README commands** (accepted by spec EC-14): commands are text only, never executed.

## Deviations

| Convention | Where | Why it is broken |
|------------|-------|------------------|
| Spec C-03 lists `meta.indexed_sha` without nullability | `OnboardingTour.meta.indexed_sha: z.string().nullable()` | `repo_index_state.last_indexed_sha` can be the `''` placeholder (`server/INSIGHTS.md:20`); null is more honest than `''`. The spec author may instead require a non-empty sha and make generation fail `not_indexed` when it is empty. |
| Spec C-01/C-03 do not define the limits object | `ONBOARDING_LIMITS` exported from the contract | One source for server clipping and the zod maxima; additive, does not change any C-03 field. |
| `new OnboardingRepository(container.db)` in route plugin setup | `server/src/modules/onboarding/routes.ts` | Same as `conventions/routes.ts:23`; the status of this pattern is an open question in `server/INSIGHTS.md:54`. Alternative: a Container getter `onboardingService` like `projectContextService` (`container.ts:198`). |
| fs access in a module without a port | `server/src/modules/onboarding/setup-sources.ts` | Same precedent as `project-context/discovery.ts:10-12` (local clone reads are not a swappable external system). |
