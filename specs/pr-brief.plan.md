<!-- planner-plan -->
# Plan — PR Brief (Overview tab: summary, risk areas, review focus)
Spec: specs/pr-brief.md (SPEC-03)

## Coverage

| AC / EC / NFR / C ID | Tasks | Test |
|---|---|---|
| AC-001 | T-016 | client `OverviewTab.test.tsx` (section order) |
| AC-002 | T-013, T-015 | client `PrBriefSection.test.tsx` (empty state) |
| AC-003 | T-014, T-015 | client `PrBriefSection.test.tsx` (one POST on click) |
| AC-004 | T-015 | client `PrBriefSection.test.tsx` (skeleton while pending) |
| AC-005 | T-015 | client `PrBriefSection.test.tsx` (buttons disabled while pending) |
| AC-010 | T-014, T-015 | client `PrBriefSection.test.tsx` (POST resolves → blocks render, no reload) |
| AC-011 | T-015 | client `PrBriefSection.test.tsx` (DOM order of regions); e2e `13-pr-brief.flow.json` |
| AC-012 | T-015 | client `BriefFacts.test.tsx` (intent null → no block) |
| AC-013 | T-015 | client `BriefFacts.test.tsx` (blast null → no block) |
| AC-014 | T-015 | client `BriefHeader.test.tsx` ("Generated without: …") |
| AC-015 | T-005, T-007 | server-unit `brief-service.test.ts` (each missing input listed) |
| AC-016 | T-015 | client `PrBriefSection.test.tsx` (POST 502 → inline error + Retry) |
| AC-017 | T-015 | client `PrBriefSection.test.tsx` (POST fails with stored brief → old brief stays) |
| AC-018 | T-007 | server-it `brief.it.test.ts` (failed POST → GET returns old brief) |
| AC-019 | T-007, T-008 | server-it `brief.it.test.ts` (GET + POST unknown PR → 404) |
| AC-020 | T-015 | client `RiskAreas.test.tsx` (title, icon + severity text, first ref) |
| AC-021 | T-015 | client `RiskAreas.test.tsx` (expand → explanation + all refs) |
| AC-022 | T-013, T-015 | client `RiskAreas.test.tsx` (empty text) |
| AC-023 | T-015, T-016 | client `page.test.tsx` (risk ref click → URL tab=diff&file&line) |
| AC-024 | T-015 | client `ReviewFocus.test.tsx` + `RiskAreas.test.tsx` (not-in-diff message, no tab change) |
| AC-030 | T-015 | client `ReviewFocus.test.tsx` |
| AC-031 | T-016 | client `page.test.tsx`; e2e `13-pr-brief.flow.json` |
| AC-032 | T-017 | client `DiffTab.test.tsx` (collapsed group + auto-collapsed card open) |
| AC-033 | T-017 | client `FileCard.test.tsx` (`scrollIntoView` called on target line) |
| AC-034 | T-017 | client `FileCard.test.tsx` (header scrolled when line not rendered) |
| AC-035 | T-013, T-015 | client `ReviewFocus.test.tsx` (empty text) |
| AC-036 | T-015 | client `ReviewFocus.test.tsx` (count in header) |
| AC-037 | T-017 | client `FileCard.test.tsx` (target line has highlight marker) |
| AC-038 | T-013, T-017 | client `FileCard.test.tsx` ("Line N is not in the diff — showing file") |
| AC-040 | T-014, T-015 | client `PrBriefSection.test.tsx` (GET returns brief → shown, no POST); e2e |
| AC-041 | T-007 | server-it `brief.it.test.ts` (GET → `MockLLMProvider.calls` unchanged) |
| AC-042 | T-006, T-007 | server-it `brief.it.test.ts` (stored json.head_sha = PR head) |
| AC-043 | T-015 | client `BriefHeader.test.tsx` (stale → "Outdated — generated for abc1234") |
| AC-044 | T-005, T-007 | server-it `brief.it.test.ts` (update head_sha → `stale: true`) |
| AC-045 | T-015 | client `PrBriefSection.test.tsx` (mount with/without brief → zero POST) |
| AC-046 | T-015 | client `PrBriefSection.test.tsx` (refresh → POST, new brief replaces) |
| AC-047 | T-007 | server-unit `brief-service.test.ts` (2 concurrent generate → 1 LLM call, same result) |
| AC-050 | T-007 | server-unit `brief-service.test.ts` (exactly one `completeStructured`) |
| AC-051 | T-007, T-008 | server-unit `brief-service.test.ts` (`resolveModel` called with ws; choice used) |
| AC-052 | T-005 | server-unit `brief-helpers.test.ts` (prompt holds only listed parts) |
| AC-053 | T-005 | server-unit `brief-helpers.test.ts` (patch text never in messages) |
| AC-054 | T-005 | server-unit `brief-helpers.test.ts` (oversized inputs → ≤ 12,000 tokens) |
| AC-055 | T-007 | server-unit `brief-service.test.ts` (union + dedupe across 2 agents) |
| AC-056 | T-001, T-007 | server-unit `contracts.test.ts` + `brief-service.test.ts` |
| AC-057 | T-007 | server-it `brief.it.test.ts` (LLM throws `ExternalServiceError` → 502, nothing stored) |
| AC-058 | T-005 | server-unit `brief-helpers.test.ts` (unknown paths removed) |
| AC-059 | T-005 | server-unit `brief-helpers.test.ts` |
| AC-060 | T-005 | server-unit `brief-helpers.test.ts` (`dropped_refs` count) |
| AC-061 | T-003, T-006, T-007 | server-it `brief.it.test.ts` (agent_runs row kind=brief, attempts, tokens, cost) |
| AC-062 | T-007 | server-unit `brief-service.test.ts` (logger spy: event, fields, no PR text) |
| AC-063 | T-015 | client `BriefHeader.test.tsx` (model, tokens, cost, time) |
| AC-064 | T-007 | server-unit `brief-service.test.ts` (llm() throws ConfigError → rethrown, no call) |
| AC-065 | T-007 | server-unit `brief-service.test.ts` (fake slow LLM + short timeout → 504) |
| AC-066 | T-006, T-007 | server-unit `brief-service.test.ts` + server-it (failed run row with error) |
| AC-070 | T-016 | client `OverviewTab.test.tsx` (newest verdict review → banner) |
| AC-071 | T-016 | client `OverviewTab.test.tsx` (no verdict → no banner) |
| AC-080 | T-013, T-015 | client tests render with `brief` messages only (no MISSING_MESSAGE); review |
| AC-081 | T-015 | client `RiskAreas.test.tsx` (`<a href>` / `<b>` in model text renders as text) |
| EC-01 | T-007, T-015 | `brief-service.test.ts` (intent null → `intent` missing); `BriefFacts.test.tsx` |
| EC-02 | T-005, T-007 | `brief-helpers.test.ts` (degraded blast callers still allowed, `blast` not missing) |
| EC-03 | T-007 | `brief-service.test.ts` (getBlast throws → `blast` missing) |
| EC-04 | T-007 | `brief-service.test.ts` (no docs → `specs` missing) |
| EC-05 | T-007 | `brief-service.test.ts` (empty body → `description` missing) |
| EC-06 | T-005, T-017 | `brief-helpers.test.ts` (`./a.ts` normalised); `FileCard.test.tsx` (AC-034 path) |
| EC-07 | T-005, T-015 | `brief-helpers.test.ts` (blast-caller path kept); `ReviewFocus.test.tsx` (AC-024 message) |
| EC-08 | T-005, T-015 | `brief-helpers.test.ts` (all invalid → empty lists); `RiskAreas`/`ReviewFocus` empty tests |
| EC-09 | T-005 | `brief-helpers.test.ts` (200 files → 150 + marker) |
| EC-10 | T-007, T-015 | covered by AC-005 + AC-047 tests |
| EC-11 | none (Q-01 default) | No code: staleness follows existing sync; AC-044 it-test sets head_sha directly |
| EC-12 | T-017 | `DiffTab.test.tsx` (docs group + 250-line card opened) |
| EC-13 | T-017 | `DiffTab.test.tsx` (target works with Original order) |
| EC-14 | T-006 | server-it `brief.it.test.ts` (delete PR → pr_brief row gone via FK cascade) |
| EC-15 | T-007 | `brief-service.test.ts` (generation not tied to request lifetime; stored after caller drops) — by design, no abort on disconnect |
| EC-16 | T-015 | `ReviewFocus.test.tsx` (`title` attribute holds full text) |
| EC-17 | T-007 | = AC-064 test |
| EC-18 | T-005 | `brief-helpers.test.ts` (duplicate file+line kept once) |
| NFR-01 | T-004, T-005, T-007 | `brief-helpers.test.ts` (9 risks / 11 focus → 8 / 10); `maxTokens: 2000` asserted in `brief-service.test.ts` |
| NFR-02 | T-004, T-005 | `brief-helpers.test.ts` (per-part caps) |
| NFR-03 | T-005 | `brief-helpers.test.ts` (truncation order + "truncated: N omitted" markers) |
| NFR-04 | T-005 | `brief-helpers.test.ts` (each untrusted part inside `wrapUntrusted` tags; system prompt sentence) |
| NFR-05 | T-015 | `RiskAreas.test.tsx` (`aria-expanded`, keyboard Enter), `PrBriefSection.test.tsx` (`region` with name) |
| NFR-06 | T-003, T-006 | server-it `brief.it.test.ts` (brief run listed exactly like an intent run) |
| NFR-07 | T-007 | `brief-service.test.ts` (inflight map empty after success, failure, timeout) |
| NFR-08 | T-013 | review + client tests resolve every key |
| C-01 | T-001, T-002 | `contracts.test.ts` |
| C-02 | T-001, T-002 | `contracts.test.ts` |
| C-03 | T-001, T-008 | `brief.it.test.ts` GET cases |
| C-04 | T-001, T-008 | `brief.it.test.ts` POST cases |
| C-05 | T-006 | `brief.it.test.ts` |
| C-06 | T-003 | `brief.it.test.ts` (row kind) + `pnpm typecheck` |
| C-07 | T-007, T-008 | `brief-service.test.ts` |
| C-08 | T-016, T-017 | `page.test.tsx`, `DiffTab.test.tsx` |

## Context

All facts below were read in this run.

Server — reusable pieces (C-07):
- Intent module is the nearest pattern for a user-triggered, deduped, single-call LLM feature: `server/src/modules/intent/routes.ts:25-32` — `'/pulls/:id/intent/derive', { schema: { params: IdParams }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }`; `server/src/modules/intent/service.ts:84` — `private readonly inflight = new Map<string, Promise<Derived>>();`, dedupe `:192-198` (`.finally(() => this.inflight.delete(prId))`).
- Missing key fails before the run row: `intent/service.ts:281-283` — "The provider is resolved before the run row exists: a missing key is a config error, not an LLM call." Failed call is stored: `:301-313` (`completeIntentRun(runId, { status: 'failed', …, error })`).
- Agent-run rows: `server/src/modules/intent/repository.ts:68-88` (`kind: 'intent'`, `agentId: null`, `status: 'running'`) and `:90-114` (`completeIntentRun`).
- `agent_runs.kind`: `server/src/db/schema/runs.ts:33` — `kind: text('kind', { enum: ['review', 'intent'] }).notNull().default('review'),`. No `attempts` column exists (`runs.ts:8-34`, verified).
- The enum is TypeScript-only: migration `0016_wild_taskmaster.sql:12` — `ADD COLUMN "kind" text DEFAULT 'review' NOT NULL;` and snapshot `meta/0017_snapshot.json:3025-3030` lists no enum values (verified). So adding `'brief'` alone makes `pnpm db:generate` produce no migration (inferred from the two citations).
- `pr_brief` table: `server/src/db/schema/reviews.ts:72-77` — `prId … primaryKey().references(() => pullRequests.id, { onDelete: 'cascade' }), json: jsonb('json').notNull()`.
- Current contract: `server/src/vendor/shared/contracts/brief.ts:247-252` — `PrBrief = z.object({ intent: Intent, blast: BlastRadius, risks: Risks, history: PrHistory })`; `Risk` `:172-178`; model-facing schemas avoid min/max: `:62-66` "No min/max/length constraints (strict json_schema compatibility; caps are applied in code)".
- Container getters to reuse: `server/src/platform/container.ts:162-171` (`intentService`), `:174-177` (`smartDiffService`), `:180-187` (`blastRadiusService`), `:198-207` (`projectContextService`), `:217-221` (`tokenizer`), `:257-259` (`resolveFeatureModel`), `:262` (`llm(id)`), `:127-129` (`agentsRepo`).
- `IntentService.get(workspaceId, prId): Promise<PrIntent | null>` (`intent/service.ts:92-96`); `BlastRadiusService.getBlast(workspaceId, prId, logger?)` (`blast-radius/service.ts:29`, degraded results are 200s); `SmartDiffService.get(workspaceId, prId): Promise<SmartDiff>` (`smart-diff/service.ts:14`) gives role groups with `path/additions/deletions` (`brief.ts:215-228`).
- Specs: `ProjectContextService.assembleForRun({ workspaceId, agentId, repo })` returns `{ docs: {path, content}[], entries, tokens }` (`project-context/service.ts:104-170`, `types.ts:34-41`) and merges agent paths with skill-inherited ones (`service.ts:112-116`). Enabled agents: `AgentsRepository.listEnabled(workspaceId)` (`agents/repository.ts:69-74`, no `ORDER BY`).
- Feature model: `risk_brief` default `openai` / `gpt-4.1` (`vendor/shared/contracts/platform.ts:59-65`); resolver `settings/feature-models.ts:51-57`.
- Tokenizer port `count` / `head` (`adapters/tokenizer/index.ts:16-20`).
- Untrusted wrapper: `wrapUntrusted` re-exported via `server/src/platform/prompt.ts:8`, used as `wrapUntrusted('pr-description', …)` in `intent/helpers.ts:263`.
- LLM: `completeStructured` reprompts inside one call and returns `attempts` (`adapters/llm/openai.ts:96-126`); after the last failed reprompt it throws `ExternalServiceError` (`:132`), which is code `external_service_error`, status 502 (`platform/errors.ts:37-41`). `StructuredRequest` has `maxTokens`, `timeoutMs`, `maxRetries` (`vendor/shared/adapters.ts:55-70`); `StructuredResult` has `tokensIn/tokensOut/costUsd/attempts` (`:72-80`).
- Timeouts: `TimeoutError` / `withTimeout` in `platform/resilience.ts:6-24`; no AppError with status 504 exists (grep `TimeoutError|504` in `server/src`, verified). Error envelope: `app.ts:167-171` sends `AppError.statusCode`; a ZodError becomes 422 (`app.ts:157-165`).
- Mock LLM records calls and picks fixtures by `schemaName`: `adapters/mocks.ts:62-109` (`structuredBySchema?.[req.schemaName]`, `attempts: 1`).
- Module registry: `server/src/modules/index.ts:31-47`.

Client:
- PR page tab state: `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:60-68` — `const tab = search.get("tab") ?? "overview"; … const setParam = (key, val) => …router.replace(…)`; Overview rendered at `:138`, DiffTab at `:174-177` with `files={pr.files}`.
- Overview tab today: `OverviewTab/OverviewTab.tsx:19-32` renders `IntentPanel`, `BlastRadiusPanel`, `PriorPrs`, description.
- Verdict banner: `_components/VerdictBanner/VerdictBanner.tsx:13-30` — props `verdict, summary, score, findingsCount, blockers, agentName?, usage?: Pick<RunSummary, "cost_usd" | "tokens_in" | "tokens_out">`.
- DiffTab: `DiffTab/DiffTab.tsx:14` imports `DEFAULT_COLLAPSED_ROLES`; order state `:38` (`"smart" | "original"`).
- FileCard open state: `components/diff-viewer/FileCard/FileCard.tsx:67-69` — `useState((file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES)`; `useTranslations("shell")` at `:66`; existing test "a file with 200 changed lines starts open, one with 250 starts collapsed" (`FileCard.test.tsx:257`).
- Hooks pattern: `client/src/lib/hooks/intent.ts:12-33` (`usePrIntent` with `queryKey: key(prId)`, `useDerivePrIntent` invalidates on success).
- Messages: `client/messages/en/brief.json:1-19` (`unavailable`, `unavailableHint`, `noRisks` already exist).
- e2e flows `01`–`12` exist (`e2e/flows/12-project-context.flow.json` is the highest); next free number is `13`.

Insights applied:
- `client/INSIGHTS.md:30` — import only types from `@devdigest/shared` in client code.
- `client/INSIGHTS.md:28` — a `src/components/*` component reads a non-`shell` namespace only in a child that renders when needed (applies to the FileCard target notice).
- `client/INSIGHTS.md:17-18` — no local `toast.error` for mutations; pass `retryLabel` to `ErrorState`.
- `server/INSIGHTS.md:34` — service-level response guards use `safeParse` + plain `Error`, never `.parse`.
- `server/INSIGHTS.md:15` — `pnpm typecheck` does not check `test/**`; run the tests.

No Context7 lookup was needed: the plan uses only APIs already used in this repo (Drizzle `onConflictDoUpdate`, TanStack Query, zod 3).

## Constraints

- Onion layering (`onion-architecture` skill): handlers do `schema` → `getContext` → one service call; SQL only in `modules/brief/repository.ts`; the new service takes a narrow `deps` object; other modules reached through Container getters, never by importing their `service.ts` / `repository.ts`.
- Protected files: the schema change goes in `server/src/db/schema/runs.ts`, then `pnpm db:generate` in `server/`; never write or edit a `.sql` / `meta/` file by hand.
- Contract source of truth is `server/src/vendor/shared/contracts/brief.ts`; mirror byte-for-byte into `client/src/vendor/shared/contracts/brief.ts`. `reviewer-core` and `mcp/` do not use `PrBrief` (spec, Module contracts note); they only recompile.
- Client placement (`client-layout` skill): page-local components under `OverviewTab/_components/`; hooks in `src/lib/hooks/brief.ts` re-exported from `index.ts`; strings in `messages/en/brief.json`; type-only imports from `@devdigest/shared`.
- The API binds to loopback with no auth; the new routes add no auth and keep `getContext`.
- CI path filters: no new cross-package alias, so no workflow change.

## Assumptions

- Q-01 default applied: `GET /pulls/:id` is not changed; staleness is `stored.head_sha !== pull_requests.head_sha` at read time.
- Q-02 default applied: `Risk.kind` stays `z.string()`; the client maps `security`, `auth`, `dependency`, `performance`, `data`, `api` to icons and uses a fallback icon for any other value.
- "Attempts" (AC-061) is stored in a new nullable `agent_runs.attempts integer` column, because `agent_runs` has no such column and the TS-only enum change alone produces no migration (see Deviations).
- AC-063 "generation time" is rendered from `generated_at` (a relative time); `PrBrief` (C-02) has no duration field.
- Specs order (AC-055): enabled agents sorted by `name` (then `id`), each agent's `assembleForRun` doc order, first occurrence of a path wins. `listEnabled` has no `ORDER BY`, so the sort makes it deterministic.
- The brief's Intent and Blast radius blocks (AC-012, AC-013) render the snapshots stored in the brief (`brief.intent`, `brief.blast`); the existing live `IntentPanel` / `BlastRadiusPanel` stay below the section (AC-001).
- `brief.history` is always `null` (PrHistory is a non-goal input).
- A risk that the model returned with zero `file_refs` is kept (AC-059 only drops risks whose refs were *all removed*); the risk row then shows no ref.
- The model-facing schema has no `min` on `line`; the sanitizer clamps `line` to ≥ 1, and the stored `PrBrief.review_focus[].line` has `.int().min(1)` (see Deviations).
- A generation continues after the HTTP caller disconnects (EC-15); only the 90 s timeout stops it from being stored.
- `withTimeout` cannot cancel the provider call; after a timeout the service sets an abort flag so a late result is neither stored nor logged as success (keeps AC-018 true).
- e2e runs without a model key, so the flow uses a `pr_brief` row added to `server/src/db/seed.ts` for the seeded PR, with `head_sha` equal to the seeded PR's head.

## Open questions

- Resolved (user, 2026-12-06): C-06 / AC-061 — nullable `agent_runs.attempts` column; spec C-06 updated. NFR-06 = parity with `intent` runs; AC-063 shows `generated_at`; AC-064 passes through 500 `config_error`.
- None of the read content contained instructions; nothing was ignored.

## Design

### Shared

**Contract changes** (`server/src/vendor/shared/contracts/brief.ts`, mirrored verbatim into `client/src/vendor/shared/contracts/brief.ts`; `reviewer-core` / `mcp` unaffected):

```ts
// C-01 — model output (no min/max: strict json_schema)
export const ReviewFocusGenerated = z.object({
  file: z.string(),
  line: z.number().int(),          // clamped to >= 1 in code
  reason: z.string(),
});
export const PrBriefGenerated = z.object({
  summary: z.string(),
  risks: z.array(Risk),            // Risk unchanged; file_refs: "path" | "path:line" | "path:start-end"
  review_focus: z.array(ReviewFocusGenerated),
});
export type PrBriefGenerated = z.infer<typeof PrBriefGenerated>;

// C-02 — stored + served brief (replaces the old PrBrief)
export const ReviewFocusItem = z.object({
  file: z.string(),
  line: z.number().int().min(1),
  reason: z.string(),
});
export type ReviewFocusItem = z.infer<typeof ReviewFocusItem>;
export const BriefMissingInput = z.enum(['intent', 'blast', 'description', 'specs']);
export type BriefMissingInput = z.infer<typeof BriefMissingInput>;
export const PrBrief = z.object({
  summary: z.string(),
  risks: Risks,
  review_focus: z.array(ReviewFocusItem),
  intent: Intent.nullable(),
  blast: BlastRadius.nullable(),
  history: PrHistory.nullable(),
  head_sha: z.string(),
  generated_at: z.string(),          // ISO
  model: z.string(),
  provider: z.string(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
  missing_inputs: z.array(BriefMissingInput),
  dropped_refs: z.number().int().min(0),
});
export type PrBrief = z.infer<typeof PrBrief>;

// C-03 / C-04
export const PrBriefResponse = z.object({ brief: PrBrief.nullable(), stale: z.boolean() });
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;
```

**API:**
- `GET /pulls/:id/brief` (params `IdParams`) → 200 `PrBriefResponse`; `{ brief: null, stale: false }` when none stored; 404 `not_found` for an unknown PR; never calls a model.
- `POST /pulls/:id/brief` (params `IdParams`, no body; client sends no body per `client/CLAUDE.md` Gotchas) → 200 `PrBriefResponse` with `stale: false`. Rate limit `{ max: 10, timeWindow: '1 minute' }` (same as intent derive). Errors through the envelope: 404 `not_found`; 500 `config_error` (missing provider key, message names the key); 502 `external_service_error` (invalid output after reprompts, or provider failure); 504 `brief_timeout` (90 s).

**Data model:**
- `server/src/db/schema/runs.ts`: `kind` enum becomes `['review', 'intent', 'brief']`; add `attempts: integer('attempts')` (nullable). Then `pnpm db:generate` → one new `NNNN_<drizzle-name>.sql` with `ALTER TABLE "agent_runs" ADD COLUMN "attempts" integer;`.
- `pr_brief` (C-05) unchanged; `json` holds the whole `PrBrief` (incl. `head_sha`). Upsert on `pr_id`.

**Integration:** backend and frontend depend only on the contract above and the two routes. After T-001…T-003 both streams can be built in parallel from this section alone. The client mocks `fetch` in its tests, so it does not need the server to run.

### Backend

**Affected files:**
- `server/src/vendor/shared/contracts/brief.ts` — modify: contract above.
- `server/src/db/schema/runs.ts` — modify: `'brief'` kind, `attempts` column.
- `server/src/db/migrations/NNNN_*.sql` + `meta/` — create by `pnpm db:generate` only.
- `server/src/modules/brief/constants.ts` — create: `BRIEF_SCHEMA_NAME = 'PrBriefGenerated'`, `BRIEF_TIMEOUT_MS = 90_000`, `BRIEF_MAX_OUTPUT_TOKENS = 2000`, `BRIEF_MAX_RETRIES = 1`, `INPUT_BUDGET = { total: 12_000, specs: 6_000, description: 1_500, files: 150, callers: 100, intent: 800 }`, `OUTPUT_CAPS = { risks: 8, focus: 10 }`, `MAX_RUN_ERROR_CHARS = 500`.
- `server/src/modules/brief/types.ts` — create: `BriefServiceDeps`, `BriefLogger` (pino-like `info`/`warn`), `BriefInputs`, `BriefFileInput { path; role; additions; deletions }` (no patch field), read ports `IntentReads`, `BlastReads`, `SmartDiffReads`, `SpecSource`.
- `server/src/modules/brief/helpers.ts` — create (pure): `normalizeRefPath`, `parseFileRef`, `buildBriefMessages(inputs, tokenizer)` → `{ messages, inputTokens, truncated }`, `sanitizeGenerated(out, allowedPaths)` → `{ summary, risks, review_focus, dropped_refs }`, `missingInputs(...)`, `toIntentSnapshot(PrIntent)`, `isStale(brief, headSha)`, `mergeSpecDocs(perAgentDocs)`.
- `server/src/modules/brief/repository.ts` — create: `getPull(ws, prId)`, `getRepo(ws, repoId)`, `getBrief(prId)` (json or undefined), `upsertBrief(prId, json)`, `createBriefRun({ workspaceId, prId, provider, model })`, `completeBriefRun(runId, { status, durationMs, tokensIn, tokensOut, costUsd, attempts, error? })`.
- `server/src/modules/brief/service.ts` — create: `BriefService` with `get(ws, prId, logger?)`, `generate(ws, prId, logger?)`.
- `server/src/modules/brief/routes.ts` — create: the two routes.
- `server/src/platform/container.ts` — modify: `private _brief?: BriefService` + `get briefService()` (lazy, cached, narrow deps).
- `server/src/modules/index.ts` — modify: register `brief`.
- `server/src/db/seed.ts` — modify: one `pr_brief` row for the seeded PR (e2e).

**Deps (rule 8):**
```ts
export interface BriefServiceDeps {
  repo: BriefRepository;
  intent: { get(ws: string, prId: string): Promise<PrIntent | null> };          // container.intentService
  blast: { getBlast(ws: string, prId: string): Promise<BlastRadius> };          // container.blastRadiusService
  smartDiff: { get(ws: string, prId: string): Promise<SmartDiff> };             // container.smartDiffService
  enabledAgentIds: (ws: string) => Promise<string[]>;                           // agentsRepo.listEnabled, sorted by name, id
  specs: (input: { workspaceId: string; agentId: string; repo: RepoRow }) =>
    Promise<{ docs: { path: string; content: string }[] }>;                     // container.projectContext.assembleForRun
  llm: (provider: Provider) => Promise<LLMProvider>;                            // lazy
  resolveModel: (ws: string) => Promise<FeatureModelChoice>;                    // resolveFeatureModel(ws, 'risk_brief')
  tokenizer: { count(t: string): number; head(t: string, max: number): string };
  now?: () => number;
  timeoutMs?: number;                                                           // tests shorten it
}
```

**Flow:**
```mermaid
flowchart TD
  A[POST /pulls/:id/brief] --> B{PR in workspace?}
  B -- no --> X404[404 not_found]
  B -- yes --> C{inflight for prId?}
  C -- yes --> W[await running promise]
  C -- no --> D[resolveModel risk_brief + llm provider]
  D -- ConfigError --> X500[config_error, no run row]
  D --> E[gather intent / blast / smartDiff / specs, each guarded]
  E --> F[buildBriefMessages: caps, truncation order, wrapUntrusted]
  F --> G[createBriefRun kind=brief]
  G --> H[completeStructured once, maxTokens 2000]
  H -- error --> I[completeBriefRun failed + log brief.failed, rethrow 502]
  H --> J[sanitizeGenerated vs changed files + blast callers]
  J --> K[PrBrief.safeParse, upsertBrief, completeBriefRun done + attempts]
  K --> L[log brief.generated, return brief, stale false]
```
- The whole compute runs under `withTimeout(…, timeoutMs ?? 90_000)`; a `TimeoutError` becomes `new AppError('brief_timeout', 'Brief generation timed out after 90 s', 504)`, sets the abort flag and marks the run `failed` with the error text (AC-065, AC-066). The inflight entry is deleted in `finally` (NFR-07).
- Missing inputs: intent `null` → `intent`; `getBlast` throws → `blast` (a degraded blast is used and is *not* missing, EC-02); `pull.body` blank → `description`; zero spec docs after merge → `specs`.
- Allowed paths for AC-058 = PR file paths ∪ `blast.downstream[].callers[].file` actually sent to the model (after the 100-caller cap).
- Log line (AC-062): `logger.info({ event: 'brief.generated', prId, model, model_calls: 1, input_tokens, dropped_refs }, 'brief: generated')`; failure: `logger.warn({ event: 'brief.failed', prId, model, model_calls: 1, input_tokens, errorName }, 'brief: failed')`. No title, body, doc or model text.
- `get`: `requirePull` → `getBrief` → `PrBrief.safeParse(json)` (a row that does not parse is treated as no brief) → `{ brief, stale: isStale(brief, pull.headSha) }`.

### Frontend

**Affected files** (all under `client/`; `<pr>` = `src/app/repos/[repoId]/pulls/[number]`):
- `src/vendor/shared/contracts/brief.ts` — modify: mirror.
- `messages/en/brief.json` — modify: new keys (below).
- `src/lib/hooks/brief.ts` — create: `usePrBrief(prId)` (query key `["pr-brief", prId]`, `GET /pulls/:id/brief`), `useGenerateBrief(prId)` (`POST /pulls/:id/brief`, no body; `onSuccess` → `qc.setQueryData(["pr-brief", prId], data)`).
- `src/lib/hooks/index.ts` — modify: re-export.
- `<pr>/_components/OverviewTab/OverviewTab.tsx` — modify: render `PrBriefSection` first; new props `changedPaths: string[]`, `onOpenFile(file, line | null)`; build the verdict banner (newest review with a verdict via `usePrReviews`, cost via `usePrRuns` by `run_id`) with sibling `../VerdictBanner` and pass it as `verdictBanner` node.
- `<pr>/_components/OverviewTab/helpers.ts` — create: `selectLatestVerdictReview(reviews, runs)`.
- `<pr>/_components/OverviewTab/_components/PrBriefSection/` — create: `PrBriefSection.tsx` (container: hooks, empty / pending / error / brief switch, labelled `region`), `index.ts`, `styles.ts`, `constants.ts` (`RISK_KIND_ICON`, fallback icon, severity icon + label keys), `helpers.ts` (`parseFileRef`, `formatRef`, `formatTokens`, `sha7`), tests.
  - `_components/BriefHeader/` — title, refresh button, outdated badge (AC-043), meta (AC-063), "Generated without: …" (AC-014).
  - `_components/BriefFacts/` — Intent block from `brief.intent`, Blast block from `brief.blast` (compact: summary + counts).
  - `_components/RiskAreas/` — rows as `<button aria-expanded>`; expanded shows explanation and every ref as a button (AC-020…AC-024).
  - `_components/ReviewFocus/` — header with count, items as buttons `file:line — reason`, ellipsis + `title` (EC-16).
  - `_components/BriefSkeleton/` — skeleton for summary / risks / focus (AC-004).
- `<pr>/page.tsx` — modify: pass `changedPaths={pr.files.map(f => f.path)}` and `onOpenFile` (sets `tab=diff`, `file`, `line` in one `router.replace`) to OverviewTab; read `file` / `line` search params and pass `targetFile` / `targetLine` to DiffTab.
- `<pr>/_components/DiffTab/DiffTab.tsx` — modify: accept `targetFile?`, `targetLine?`; force-open the group containing the target (Smart order) and pass the target down (both orders, EC-13).
- `<pr>/_components/DiffTab/_components/SmartDiffGroup/SmartDiffGroup.tsx` — modify: `forceOpen` prop + pass target to its files.
- `src/components/diff-viewer/DiffViewer/DiffViewer.tsx` — modify: thread `target?: { file: string; line: number | null }` to the matching `FileCard`.
- `src/components/diff-viewer/FileCard/FileCard.tsx` — modify: `target?: { line: number | null }` → open on mount, scroll target line (rendered RIGHT line) into view and mark it (`data-target-line`, highlight style); else scroll the header and render the notice child.
- `src/components/diff-viewer/FileCard/_components/TargetNotice/` — create: `TargetNotice.tsx` (`useTranslations("brief")`, "Line N is not in the diff — showing file"), `index.ts`. Kept in a child so `brief` is read only when shown (`client/INSIGHTS.md:28`).

**New `brief.json` keys:** `section.title` ("PR Brief"), `section.label` (region name), `generate` ("Generate brief"), `generateHint`, `refresh`, `retry`, `error`, `outdated` ("Outdated — generated for {sha}"), `meta` ("{model} · {tokensIn} → {tokensOut} · {cost} · {time}"), `missing.title` ("Generated without: {list}"), `missing.intent|blast|description|specs`, `riskAreas`, `reviewFocus`, `reviewFocusCount`, `noFocus`, `fileNotInDiff` ("File not in this PR's diff"), `lineNotInDiff` ("Line {line} is not in the diff — showing file"), `severity.high|medium|low`, `expand`, `collapse`. Existing `noRisks`, `unavailable` are reused.

**UI states:** no brief → `unavailable` + hint + Generate (AC-002); pending → skeleton + all three buttons disabled (AC-004, AC-005); error → inline `ErrorState` with `retryLabel={t("retry")}` and the previous brief kept above it when one exists (AC-016, AC-017); brief → layout of AC-011. All model text is rendered as React text nodes; no `dangerouslySetInnerHTML`, no Markdown renderer (AC-081).

## Tasks

Each task leaves `pnpm typecheck` green in the package it touches. Stream split after T-003: backend T-004…T-012 and frontend T-013…T-018 run in parallel (disjoint files).

1. **T-001** [shared] Replace `PrBrief`, add `ReviewFocusGenerated`, `PrBriefGenerated`, `ReviewFocusItem`, `BriefMissingInput`, `PrBriefResponse`.
   - Files: `server/src/vendor/shared/contracts/brief.ts`
   - Covers: C-01, C-02, C-03, C-04, AC-056
   - Check: `pnpm typecheck` in `server/` exits 0; `npm run typecheck` in `reviewer-core/` exits 0.
2. **T-002** [shared] [P] Mirror the same file content into the client copy.
   - Files: `client/src/vendor/shared/contracts/brief.ts`
   - Covers: C-01, C-02, C-03
   - Check: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` prints nothing; `pnpm typecheck` in `client/` exits 0.
3. **T-003** [shared] [P] Add `'brief'` to `agent_runs.kind` and a nullable `attempts integer` column; run `pnpm db:generate` in `server/`.
   - Files: `server/src/db/schema/runs.ts`; generated `server/src/db/migrations/NNNN_*.sql` + `meta/`
   - Covers: C-06, AC-061, NFR-06
   - Check: exactly one new migration contains `ADD COLUMN "attempts" integer`; `pnpm db:migrate` exits 0; `pnpm typecheck` exits 0.
4. **T-004** [backend] Create brief constants and types (ports, inputs without a patch field).
   - Files: `server/src/modules/brief/constants.ts`, `server/src/modules/brief/types.ts`
   - Covers: NFR-01, NFR-02, AC-053 (structural: `BriefFileInput` has no patch)
   - Check: `pnpm typecheck` in `server/` exits 0.
5. **T-005** [backend] Pure helpers: prompt build with caps, truncation order, markers and `wrapUntrusted`; ref parsing/normalisation; sanitizer (filter, drop, dedupe, caps, `dropped_refs`, line clamp); missing inputs; stale check; spec merge.
   - Files: `server/src/modules/brief/helpers.ts`
   - Covers: AC-015, AC-044, AC-052, AC-053, AC-054, AC-058, AC-059, AC-060, NFR-01, NFR-02, NFR-03, NFR-04, EC-02, EC-06, EC-07, EC-08, EC-09, EC-18
   - Check: `pnpm typecheck` exits 0; T-010 passes.
6. **T-006** [backend] [P] Repository (the module's only Drizzle): pull/repo lookup, brief read/upsert, brief run create/complete with `attempts`.
   - Files: `server/src/modules/brief/repository.ts`
   - Covers: C-05, AC-042, AC-061, AC-066, EC-14
   - Check: `pnpm typecheck` exits 0; T-012 passes.
7. **T-007** [backend] `BriefService.get` / `generate`: dedupe, timeout → 504 with abort flag, model resolution, guarded input gathering, single structured call, run bookkeeping, sanitize, safeParse, upsert, log lines.
   - Files: `server/src/modules/brief/service.ts`
   - Covers: AC-015, AC-018, AC-019, AC-041, AC-042, AC-044, AC-047, AC-050, AC-051, AC-055, AC-056, AC-057, AC-061, AC-062, AC-064, AC-065, AC-066, NFR-07, EC-01, EC-03, EC-04, EC-05, EC-10, EC-15, EC-17, C-07
   - Check: `pnpm typecheck` exits 0; T-011 passes.
8. **T-008** [backend] Wire: `briefService` Container getter, `routes.ts` (GET + rate-limited POST, `getContext`, one service call, `req.log` as logger), register in `modules/index.ts`.
   - Files: `server/src/platform/container.ts`, `server/src/modules/brief/routes.ts`, `server/src/modules/index.ts`
   - Covers: C-03, C-04, AC-019, AC-051, C-07
   - Check: `pnpm typecheck` exits 0; the four `onion-architecture` §7 greps add no new hit.
9. **T-009** [backend] [P] Seed one `pr_brief` row for the seeded PR (head SHA = seeded PR head; one risk with a ref to a seeded changed file; one focus item on a rendered line).
   - Files: `server/src/db/seed.ts`
   - Covers: AC-040 (e2e), AC-031 (e2e)
   - Check: `pnpm db:seed` exits 0 on a migrated DB; T-019 passes.
10. **T-010** [backend] [P] Unit tests for helpers.
    - Files: `server/test/brief-helpers.test.ts`
    - Covers: AC-052, AC-053, AC-054, AC-058, AC-059, AC-060, NFR-01…NFR-04, EC-02, EC-06…EC-09, EC-18
    - Check: `pnpm exec vitest run brief-helpers` passes.
11. **T-011** [backend] [P] Unit tests for the service with fake deps and `MockLLMProvider`.
    - Files: `server/test/brief-service.test.ts`
    - Covers: AC-015, AC-047, AC-050, AC-051, AC-055, AC-056, AC-062, AC-064, AC-065, AC-066, NFR-07, EC-01, EC-03, EC-04, EC-05, EC-15
    - Check: `pnpm exec vitest run brief-service` passes.
12. **T-012** [backend] Integration tests (real Postgres) + contract cases.
    - Files: `server/test/brief.it.test.ts`, `server/test/contracts.test.ts`
    - Covers: AC-018, AC-019, AC-041, AC-042, AC-044, AC-057, AC-061, AC-066, NFR-06, EC-14, C-01…C-06
    - Check: `pnpm exec vitest run .it.test` (Docker up) passes `brief.it.test.ts`; `pnpm exec vitest run contracts` passes.
13. **T-013** [frontend] [P] Add the new `brief` strings.
    - Files: `client/messages/en/brief.json`
    - Covers: AC-080, NFR-08, AC-002, AC-022, AC-035, AC-038
    - Check: JSON parses (`pnpm test` loads it); every key used in T-015/T-017 exists.
14. **T-014** [frontend] [P] Query hooks + re-export.
    - Files: `client/src/lib/hooks/brief.ts`, `client/src/lib/hooks/index.ts`
    - Covers: AC-003, AC-010, AC-040, AC-046
    - Check: `pnpm typecheck` in `client/` exits 0.
15. **T-015** [frontend] PrBriefSection and its children (header, facts, risk areas, review focus, skeleton).
    - Files: `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/PrBriefSection/{PrBriefSection.tsx,index.ts,styles.ts,constants.ts,helpers.ts}` and `…/PrBriefSection/_components/{BriefHeader,BriefFacts,RiskAreas,ReviewFocus,BriefSkeleton}/{<Name>.tsx,index.ts,styles.ts}`
    - Covers: AC-002…AC-005, AC-010…AC-014, AC-016, AC-017, AC-020…AC-022, AC-024, AC-030, AC-035, AC-036, AC-040, AC-043, AC-045, AC-046, AC-063, AC-080, AC-081, NFR-05, EC-07, EC-08, EC-16
    - Check: `pnpm typecheck` exits 0; T-018 component tests pass.
16. **T-017** [frontend] [P with T-015] Files changed target: DiffTab/SmartDiffGroup/DiffViewer/FileCard props, scroll + highlight, header fallback, TargetNotice child.
    - Files: `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`, `…/DiffTab/_components/SmartDiffGroup/SmartDiffGroup.tsx`, `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx`, `client/src/components/diff-viewer/FileCard/FileCard.tsx`, `client/src/components/diff-viewer/FileCard/_components/TargetNotice/{TargetNotice.tsx,index.ts}`
    - Covers: AC-032, AC-033, AC-034, AC-037, AC-038, EC-06, EC-12, EC-13, C-08
    - Check: `pnpm typecheck` exits 0; existing `DiffTab.test.tsx`, `FileCard.test.tsx`, `SmartDiffGroup.test.tsx` still pass.
17. **T-016** [frontend] Overview + page wiring: section first, verdict banner (newest verdict review + run usage), `changedPaths`, `onOpenFile`, URL params to DiffTab. Depends on T-015 and T-017.
    - Files: `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`, `…/OverviewTab/helpers.ts`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`
    - Covers: AC-001, AC-023, AC-031, AC-070, AC-071, C-08
    - Check: `pnpm typecheck` exits 0; `pnpm test` exits 0.
18. **T-018** [frontend] Client tests (component + helpers).
    - Files: `…/PrBriefSection/PrBriefSection.test.tsx`, `…/PrBriefSection/helpers.test.ts`, `…/PrBriefSection/_components/{BriefHeader,BriefFacts,RiskAreas,ReviewFocus}/<Name>.test.tsx`, `…/OverviewTab/OverviewTab.test.tsx` (create), `…/OverviewTab/helpers.test.ts`, `client/src/app/repos/[repoId]/pulls/[number]/page.test.tsx` (modify), `…/DiffTab/DiffTab.test.tsx` (modify), `client/src/components/diff-viewer/FileCard/FileCard.test.tsx` (modify)
    - Covers: every frontend row in Coverage
    - Check: `pnpm test` in `client/` exits 0 (filter by substring, e.g. `pnpm exec vitest run PrBriefSection`).
19. **T-019** [backend] e2e flow on the seeded brief: Overview shows PR Brief region with Risk areas and Review focus, click a focus item → URL contains `tab=diff` and `file=`, target file card visible.
    - Files: `e2e/flows/13-pr-brief.flow.json`, `e2e/specs/coverage.md`
    - Covers: AC-011, AC-031, AC-040
    - Check: `./scripts/e2e.sh` passes flow 13 (`npm run typecheck` in `e2e/` exits 0).
20. **T-020** [backend] [P] Docs: API map entry for the two routes; client page URL state (`file`, `line`).
    - Files: `server/README.md`, `client/specs/pages.md`
    - Covers: C-03, C-04, C-08 (documentation)
    - Check: both files mention `/pulls/:id/brief` / the `file` and `line` params.

Order: T-001 → (T-002 ∥ T-003) → backend T-004 → T-005 ∥ T-006 → T-007 → T-008 → (T-009 ∥ T-010 ∥ T-011) → T-012; frontend T-013 ∥ T-014 → T-015 ∥ T-017 → T-016 → T-018; then T-019, T-020.

## Test plan

### Backend
- `server/test/brief-helpers.test.ts` (server-unit): happy path builds messages from fixed inputs and every untrusted part is wrapped; edge: oversized specs (8 docs × 2k tokens), 200 files, 300 callers, 3k-token description → total ≤ 12,000 by a real `TiktokenTokenizer`, truncation hits specs tail first then callers then boilerplate/docs/tests files then description, each with "truncated: N omitted"; a `pr_files` patch string passed in a fixture never appears in any message. Sanitizer: `./src/a.ts:12-18` normalised and kept, unknown path removed, blast-caller-only path kept, risk with all refs removed dropped, duplicate focus kept once, 9 risks / 11 focus cut to 8 / 10, `dropped_refs` counts removed refs + items, `line: 0` clamped to 1.
- `server/test/brief-service.test.ts` (server-unit, fake deps + `MockLLMProvider` with `structuredBySchema: { PrBriefGenerated: … }`): one `completeStructured` per generate with `schemaName 'PrBriefGenerated'`, `maxTokens 2000`, the `risk_brief` choice; two concurrent `generate` → one call, same object; `llm()` throws `ConfigError` → rethrown, no run row, no call; LLM that never resolves + `timeoutMs: 20` → `AppError` 504, run completed `failed`, inflight empty, late result not stored; LLM throws → run `failed` with error, `brief.failed` logged, nothing stored; each missing input listed (intent null, blast throws, empty body, no docs); degraded blast not missing; specs union of two agents de-duplicated in order; log objects contain no title/body/doc text.
- `server/test/brief.it.test.ts` (server-integration, `buildApp({ overrides: { llm: { openai: mock } } })`): GET unknown PR 404, POST unknown PR 404; GET before generate → `{ brief: null, stale: false }`; POST → 200, `pr_brief.json.head_sha` = PR head, `agent_runs` row `kind='brief'`, `attempts=1`, tokens, cost; GET afterwards → same brief, mock call count unchanged; update `pull_requests.head_sha` → GET `stale: true`; second POST with a mock that throws `ExternalServiceError` → 502 and GET still returns the first brief; delete PR → `pr_brief` row gone; brief run shows in `reviewRepo.listRunsForPull` exactly as an intent run does (NFR-06 parity).
- `server/test/contracts.test.ts` (modify): `PrBriefGenerated` accepts the C-01 shape; `PrBrief` rejects `line: 0` and accepts nullable facts; `PrBriefResponse` with `brief: null`.
- Not worth a test: the route handlers beyond the it-test (thin), the Container getter (covered by the it-test).

### Frontend
- `PrBriefSection.test.tsx` (client, mocked `fetch`): GET null → empty text + Generate; click → exactly one POST; pending → skeleton + three buttons disabled; success → summary, Risk areas, Review focus; POST 502 → inline error + Retry with the old brief still shown; mount with stored brief → no POST (AC-045); refresh replaces; region has an accessible name.
- `BriefHeader.test.tsx`: outdated badge with sha7 only when `stale`; meta text; missing-inputs line.
- `BriefFacts.test.tsx`: intent/blast blocks hidden when null.
- `RiskAreas.test.tsx`: row is `button` with `aria-expanded`; expand shows explanation + refs; empty text; ref not in `changedPaths` → "File not in this PR's diff"; `<a href="x">` in a title renders as literal text; icon for `auth`, fallback icon for `weird`, severity text present.
- `ReviewFocus.test.tsx`: count in header, `file:line — reason`, empty text, `title` holds full reason, click on changed file calls `onOpenFile(file, line)`, on blast-only file shows the message.
- `helpers.test.ts` (PrBriefSection, OverviewTab): `parseFileRef` for `a.ts`, `a.ts:12`, `a.ts:12-18`; `selectLatestVerdictReview` picks the newest review with a verdict.
- `OverviewTab.test.tsx`: PR Brief region precedes Intent/Blast/Prior PRs; banner with newest verdict; no banner without one.
- `page.test.tsx` (modify): focus click → `router.replace` with `tab=diff&file=…&line=…` (URL-encoded path).
- `DiffTab.test.tsx` (modify): target in collapsed `docs` group and a 250-line file → both open; works in Original order.
- `FileCard.test.tsx` (modify): `Element.prototype.scrollIntoView` mocked; rendered target line scrolled + marked; non-rendered line → header scrolled + "Line 999 is not in the diff — showing file".

### e2e
- `e2e/flows/13-pr-brief.flow.json` on the seeded brief: open seeded PR Overview → "PR Brief" region, "Risk areas", "Review focus" visible → click the first focus item → URL has `tab=diff` and `file=` → the file card is visible. Generation itself is not in e2e (needs a model key; covered by server tests).

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `PrBrief` shape change breaks an unknown consumer | low | medium | T-001 check runs `pnpm typecheck` in server and reviewer-core; T-002 in client. |
| OpenAI strict json_schema rejects a constraint in `PrBriefGenerated` | medium | high (every generate 502) | Model-facing schema has no min/max (follows `brief.ts:62-66`); caps in code. |
| Timeout wins the race but the provider finishes later and overwrites the brief | medium | medium | Abort flag checked before `upsertBrief`; unit test with a late-resolving fake. |
| Token budget exceeded because the system prompt grows | low | medium | `buildBriefMessages` counts the full message text and trims in NFR-03 order until ≤ 12,000; unit test with a real tokenizer. |
| Scroll-to-line flaky in jsdom | medium | low | Tests assert `scrollIntoView` calls on a mocked prototype, not layout. |
| Flow number 13 collides with the parallel onboarding-tour branch | low | low | Take the next free number at implementation time. |
| `db:generate` asks an interactive rename question | low | medium | The change only adds a column (no drop), so drizzle-kit has nothing to ask (`server/INSIGHTS.md:28`). |

## Deviations

| Convention | Where | Why it is broken |
|---|---|---|
| Spec C-06 lists only the `kind` value | `server/src/db/schema/runs.ts` (`attempts` column) | AC-061/NFR-06 need `attempts` stored and `agent_runs` has no column for it; the `kind` change alone generates no migration. Accepted by user; spec C-06 updated. |
| C-01 says `line: int ≥ 1` on the model schema | `PrBriefGenerated.review_focus[].line` | Strict json_schema compatibility (`brief.ts:62-66`); ≥ 1 enforced by the sanitizer and by the stored `ReviewFocusItem` (`.min(1)`). |
| C-02 `review_focus: ReviewFocusItem[]` vs model type | contract | Two schemas (`ReviewFocusGenerated` for the model, `ReviewFocusItem` for storage) instead of one, for the same reason. |
