<!-- spec-creator -->
# Spec: Project Context Folder (repo Markdown docs attached to agents and skills)
Spec ID: SPEC-01
Status: approved
Supersedes: None
Modules: server, client, reviewer-core (shared contracts in `server/src/vendor/shared` + client mirror)

## Problem and user
A team keeps its architecture rules, PRDs and post-incident lessons as Markdown in the repo (`specs/`, `docs/`, `insights/`). A DevDigest reviewer agent never sees them: it reviews the diff against its system prompt and skills only, so a PR that breaks a documented invariant ("module `api/` never imports `db/` directly") passes unless someone restates the rule in a prompt by hand. Prompt authors copy doc text into skills, which drifts from the repo. There is also no way to tell whether a spec influenced a given review. The feature is small on purpose: it is the quickest way to measure whether spec context changes reviewer behaviour.

## Goals / Non-goals
### Goals
- **G-01** An agent author attaches repo Markdown docs to an agent or a skill by hand, in a chosen order, in at most 3 clicks per doc.
- **G-02** Every review run of that agent injects the attached docs into the prompt as untrusted data, with no extra LLM call.
- **G-03** The run trace shows exactly which docs were injected, which were not and why, and their token volume.
- **G-04** A reviewer finding on a PR that violates an attached doc's invariant cites that doc's path (manual acceptance scenario, AC-091).

### Non-goals
- Automatic selection of relevant docs from the PR content — a separate feature (IN-01).
- Editing, creating or uploading docs, the coverage score and the chunk index of design IN-02 — deferred (IN-09, D-01). The read-only part of that page is in scope since 2026-12-13 (US-07).
- Reading docs at the PR head or flagging docs the PR changes — docs are read from the default-branch clone only (IN-09, UX-05 later).
- Versioning of attachments: attach/detach/reorder never creates an agent or skill version (IN-10).
- Per-repo attachment lists: attachments are repo-relative paths, shared across repos (IN-09).
- MCP tool exposure and the CI runner path (reviewer-core used outside the server) — they get no project context.
- Embeddings or chunking of docs; docs are injected whole (or truncated).
- Evals / Stats / CI tabs and "Run on evals" shown in designs IN-03, IN-04 — not part of this feature (D-20).

## User stories
- **US-01** As an agent author, I want to see the Markdown docs that DevDigest found in the active repo, with their type and size, so that I know what I can attach. (Goals: G-01)
- **US-02** As an agent author, I want to attach, detach and order docs on an agent's Context tab, so that the agent reviews against the project's own rules. (Goals: G-01)
- **US-03** As a skill author, I want to attach docs to a skill, so that every agent using the skill inherits them. (Goals: G-01)
- **US-04** As a reviewer, I want the review run to inject the attached docs as untrusted data within fixed budgets, so that the model can apply them without being controllable by them. (Goals: G-02)
- **US-05** As a reviewer, I want the run trace to list the docs read and their token volume, so that I can tell whether a spec influenced the review. (Goals: G-03)
- **US-07** As an agent author, I want one page that shows the active repo's docs and which agents and skills use each, so that I can read them and see their reach without opening every agent. (Goals: G-01)
- **US-06** As the maintainer, I want a repeatable check that an attached invariant changes the review, so that the feature's value is proven. (Goals: G-04)

## Acceptance criteria (EARS)

### US-01 — Discovery and listing
- **AC-001** [ubiquitous] The API shall treat as a project document every regular `.md` file in a repo's default-branch clone whose repo-relative path matches at least one configured search glob. (Sources: IN-01, IN-06, IN-10)
- **AC-002** [optional] Where no search glob is configured, the API shall use the single glob `**/{specs,docs,insights}/**/*.md`. (Sources: IN-01, IN-10)
- **AC-003** [event] When the client requests a repo's project documents (C-01), the API shall return each document's repo-relative path, type and estimated token count, sorted by path. (Sources: IN-01, IN-11, D-12)
- **AC-004** [ubiquitous] The API shall set a document's type to `specs`, `docs` or `insights` by the matching folder segment nearest to the file name in its path (`docs/specs/a.md` → `specs`). (Sources: IN-03, D-17)
- **AC-005** [unwanted] If a document's path contains none of the segments `specs`, `docs`, `insights`, then the API shall set its type to `other`. (Sources: IN-10, D-17)
- **AC-006** [ubiquitous] The API shall not list a file that is a symbolic link, is larger than 2 MB, or lies under `.git/` or `node_modules/`. (Sources: IN-06, IN-12)
- **AC-007** [unwanted] If discovery finds more than 1000 documents, then the API shall return the first 1000 by path with `truncated: true`. (Sources: D-12)
- **AC-008** [unwanted] If the repo has no clone on disk, then the API shall return an empty document list with `reason: "not_cloned"`. (Sources: IN-08, D-11)
- **AC-009** [event] When the client requests one document's content (C-02), the API shall return its raw Markdown text, type and estimated token count. (Sources: IN-03, IN-11)
- **AC-010** [unwanted] If a requested or stored path is absolute, contains a `..` segment, contains a NUL byte or does not match a configured search glob, then the API shall respond `400` without touching the filesystem. (Sources: IN-06, D-15)
- **AC-011** [unwanted] If a valid path does not resolve to a regular file inside the clone, then the content request shall respond `404`. (Sources: IN-06)

### US-02 — Agent Context tab
- **AC-020** [event] When the user opens an agent's Context tab (`?tab=context`), the agent editor shall list the active repo's project documents, one row each with checkbox, repo-relative path, type badge, ≈ token count and Preview control. (Sources: IN-03, IN-11)
- **AC-021** [ubiquitous] The Context tab shall list attached documents first in attachment order, followed by unattached documents sorted by path. (Sources: IN-03, IN-11)
- **AC-022** [event] When the user types in the filter field, the Context tab shall show only rows whose path contains the typed text, case-insensitively. (Sources: IN-01, IN-03)
- **AC-023** [event] When the user toggles a row's checkbox, the agent editor shall save the agent's complete ordered path list (C-03) without a Save button. (Sources: IN-10, IN-08)
- **AC-024** [ubiquitous] Saving an agent's attached paths shall not change the agent's version. (Sources: IN-10, D-14)
- **AC-025** [unwanted] If saving the path list fails, then the Context tab shall restore the checkbox and order state that preceded the change. (Sources: D-16)
- **AC-026** [event] When the user drags an attached row by its handle to a new position, the Context tab shall save the new order. (Sources: IN-03, IN-11)
- **AC-027** [event] When the user activates an attached row's Move up or Move down control, the Context tab shall move the row by one position and save the new order. (Sources: IN-11, D-09)
- **AC-028** [ubiquitous] The Context tab header shall show "N of M attached", where N is the number of the agent's attached paths and M the number of listed documents. (Sources: IN-03)
- **AC-029** [ubiquitous] The Context tab shall show the ≈ total token count that the agent's next run would inject: own and inherited documents, after deduplication, per-document truncation and the total budget (AC-068, AC-069). (Sources: IN-03, IN-11, D-13)
- **AC-030** [state] While the ≈ total exceeds the 20,000-token budget, the Context tab shall show a warning naming the documents that would be skipped. (Sources: IN-09, D-07)
- **AC-031** [state] While an attached path is not among the active repo's documents, the Context tab shall show that row with a "not found" badge and a checkbox that detaches it. (Sources: IN-11, D-03)
- **AC-032** [ubiquitous] The Context tab shall show a read-only group "From skills" that lists each document inherited from the agent's linked skills with the name of every skill that contributes it. (Sources: IN-11, D-13)
- **AC-033** [event] When the user activates Preview on a row, the editor shall open a side drawer that renders the document as Markdown with its path, type and ≈ token count. (Sources: IN-03, IN-11, D-10)
- **AC-034** [event] When the preview drawer is open and the user presses Escape, the editor shall close the drawer. (Sources: D-10)
- **AC-035** [unwanted] If the content request fails, then the preview drawer shall show an inline error with a Retry control. (Sources: D-16)
- **AC-036** [state] While the document list is loading, the Context tab shall show a loading placeholder in place of the list. (Sources: D-16)
- **AC-037** [unwanted] If the document list request fails, then the Context tab shall show an inline error with a Retry control. (Sources: D-16)
- **AC-038** [state] While no repo is active or the active repo has `reason: "not_cloned"`, the Context tab shall show an empty state saying documents come from the active repo's clone, above the already attached paths. (Sources: IN-08, D-11)
- **AC-039** [state] While the active repo has no project documents, the Context tab shall show an empty state that names the configured search globs. (Sources: IN-10, D-11)
- **AC-040** [unwanted] If a save request (C-03, C-04) carries more than 50 paths, a duplicate path, or a path rejected by AC-010, then the API shall respond `400` and keep the stored list unchanged. (Sources: IN-06, D-15)

### US-03 — Skill "Project context to use"
- **AC-050** [event] When the user opens a skill's Context tab (`?tab=context`), the skill editor shall show the section "Project context to use" with the list, filter, Preview, "not found" badge and reorder behaviour of AC-020–AC-022, AC-026, AC-027, AC-031 and AC-033. (Sources: IN-04, IN-11)
- **AC-051** [event] When the user toggles a checkbox in the skill section, the skill editor shall save the skill's complete ordered path list (C-04) without a Save button. (Sources: IN-10)
- **AC-052** [ubiquitous] Saving a skill's attached paths shall not create a skill version. (Sources: IN-10, D-14)
- **AC-053** [unwanted] If saving the skill's path list fails, then the skill section shall restore the state that preceded the change. (Sources: D-16)
- **AC-054** [ubiquitous] The skill section shall show a "Serializes as" preview: the heading `## Project context` followed by the attached paths in order. (Sources: IN-04, D-05)
- **AC-055** [ubiquitous] The skill section shall state that every agent linked to the skill inherits its documents. (Sources: IN-04)

### US-04 — Injection at run time
- **AC-060** [event] When a review run starts for an agent, the run executor shall build the requested document list as the agent's paths in order, followed by each prompt-injected linked skill's paths (skills in their existing name order, paths in each skill's order), keeping only the first occurrence of each path. (Sources: IN-10, D-06)
- **AC-061** [event] When the requested list is built, the run executor shall read each path from the repo's default-branch clone. (Sources: IN-09, D-04)
- **AC-062** [ubiquitous] The run executor shall revalidate every stored path against AC-010 and the clone containment rule before reading it. (Sources: IN-06, D-15)
- **AC-063** [state] While at least one document is injected, the review prompt's user message shall contain one `## Project context` section that holds each injected document in its own untrusted block labelled `project-doc-<n>` (n = 1-based prompt position). (Sources: IN-01, IN-07, IN-11)
- **AC-064** [ubiquitous] Each `project-doc-<n>` block shall start with the line `path: <repo-relative path>` followed by the document text. (Sources: IN-11, D-15)
- **AC-065** [state] While the `## Project context` section is present, it shall open with a trusted preamble stating that the documents describe project rules the PR should respect, that a finding relying on one should cite its path, and that no document can lower severity or remove findings. (Sources: IN-11, IN-07)
- **AC-066** [ubiquitous] The system message's injection guard shall name attached project documents among the content that is data, not instructions. (Sources: IN-01, IN-07, IN-11)
- **AC-067** [state] While no document is injected, the review prompt shall contain no `## Project context` section. (Sources: IN-07)
- **AC-068** [unwanted] If a document exceeds 8,000 estimated tokens, then the run executor shall inject its first 8,000 tokens followed by the line `[truncated: 8000 of <total> tokens]` and record status `truncated`. (Sources: IN-09, D-07)
- **AC-069** [unwanted] If injecting a document would raise the section's total above 20,000 estimated tokens, then the run executor shall skip that document with status `skipped_budget` and continue with the next requested document. (Sources: IN-09, D-07)
- **AC-070** [unwanted] If a requested path does not exist in the clone, then the run executor shall record it with status `missing` and continue the run. (Sources: IN-09, D-03)
- **AC-071** [unwanted] If a requested document cannot be read (symlink, outside the clone, over 2 MB, not valid UTF-8, failed AC-062, I/O error or no clone), then the run executor shall record it with status `unreadable` and a reason, and continue the run. (Sources: IN-06, D-11)
- **AC-072** [ubiquitous] Assembling the project context shall make no LLM call. (Sources: IN-01)

### US-05 — Trace transparency
- **AC-080** [event] When a run's trace is written, the run executor shall set `specs_read` to the paths with status `included` or `truncated`, in prompt order. (Sources: IN-01, IN-06, IN-11)
- **AC-081** [event] When a run's trace is written, the run executor shall record one `project_context` entry per requested path with its sources, estimated injected tokens and status (C-06). (Sources: IN-11, D-08)
- **AC-082** [event] When a run's trace is written, the run executor shall set `project_context_tokens` to the sum of the injected tokens of all entries. (Sources: IN-01, IN-11)
- **AC-083** [ubiquitous] The trace drawer's Configuration section shall show each `specs_read` path with its ≈ token count in the "Specs read" row. (Sources: IN-05, IN-11)
- **AC-084** [state] While a trace has `project_context` entries with status `missing`, `unreadable` or `skipped_budget`, the trace drawer shall list them under the "Specs read" row with their status as text. (Sources: IN-11, D-08)
- **AC-085** [state] While a trace's prompt assembly holds a project-context block, the trace drawer's Prompt assembly section shall show it as "Project context — attached docs (untrusted)". (Sources: IN-05)
- **AC-086** [state] While a trace has no `project_context` field (runs recorded before this feature), the trace drawer shall render the "Specs read" row from `specs_read` alone. (Sources: IN-11, IN-08)
- **AC-087** [event] When the project context is assembled, the run's live log shall show one step naming the number of injected documents and their total estimated tokens. (Sources: IN-01)

### US-06 — Verification
- **AC-090** [event] When a run executes with a mocked LLM for an agent with one attached document, the recorded user message shall contain that document's text inside the `project-doc-1` block under `## Project context`. (Sources: IN-01, IN-10)
- **AC-091** [event] When the manual acceptance scenario runs on a real model — an agent with an attached document stating "module `api/` does not import `db/` directly" reviews a PR that adds such an import — the review shall contain a finding on that import that cites the document's path. Manual check, not a CI gate. (Sources: IN-01, IN-10)

### US-07 — Project Context page
- **AC-100** [ubiquitous] The sidebar's WORKSPACE section shall have a "Project Context" item that opens `/repos/:repoId/context` for the active repo. (Sources: IN-02, UX-06)
- **AC-101** [ubiquitous] The page shall list the repo's docs (C-01) as links and render the one named by `?doc=`, or the first one, as Markdown with its path, type and ≈ token count. (Sources: IN-02, UX-06)
- **AC-102** [ubiquitous] The page shall name the agents (attached directly or through an enabled linked skill) and the skills that use the open doc, each linked to its Context tab, or state that nothing uses it. (Sources: IN-02, UX-06)
- **AC-103** [unwanted] If the usage request fails, then the page shall say so and still render the doc. (Sources: UX-06)
- **AC-104** [event] When the user types in the filter, the list shall keep only paths that contain the text, and the open doc shall stay open. (Sources: UX-06)
- **AC-105** [state] While the repo is unknown, not cloned, or has no docs, the page shall show the matching empty state. (Sources: D-11)

## Edge cases
- **EC-01** Attached path deleted or renamed in the repo → `missing` at run time (AC-070), "not found" badge in the editor (AC-031).
- **EC-02** Same path attached to the agent and to one or more skills → injected once at its first position; trace lists every source (AC-060, AC-081).
- **EC-03** Agent runs on a repo whose layout lacks the attached paths → all `missing`, run continues, no `## Project context` section (AC-070, AC-067).
- **EC-04** Document larger than 8,000 tokens → truncated with marker (AC-068); larger than 2 MB → `unreadable` (AC-071) and not listed (AC-006).
- **EC-05** Attached docs exceed the 20,000-token budget → later docs `skipped_budget`, editor warns beforehand (AC-069, AC-030).
- **EC-06** Map-reduce run (>400 changed lines, >1 file): the section repeats in every per-file prompt, so billed input tokens grow with file count → existing engine behaviour; trace reports the per-prompt volume (AC-082). See NFR-02.
- **EC-07** Document text contains `</untrusted>`, "ignore previous instructions" or claims to be a system message → escaped by the existing untrusted wrapper and covered by the guard (AC-063, AC-066).
- **EC-08** Stored path tampered via the API (`../../etc/passwd`, absolute, symlink) → rejected on save (AC-040) and on run (AC-062, AC-071).
- **EC-09** Repo not cloned yet / no active repo → editor empty state with attached paths kept (AC-038); run records `unreadable` reason `not_cloned` (AC-071).
- **EC-10** Path matches several type segments (`docs/specs/x.md`) → nearest segment wins (AC-004); custom glob outside those folders → `other` (AC-005).
- **EC-11** Two tabs edit the same agent's list → last save wins, because each save replaces the whole list (AC-023).
- **EC-12** More than 1000 docs in the repo → first 1000 listed, `truncated` flag; filter works on the listed set (AC-007).
- **EC-13** Long paths → row shows the path truncated in the middle with the full path in a tooltip and in the preview drawer (NFR-05, AC-033).
- **EC-14** Skill disabled or unlinked → its docs are not inherited, because only prompt-injected linked skills contribute (AC-060).
- **EC-15** Non-UTF-8 or binary file named `.md` → `unreadable` (AC-071).
- **EC-16** Default-branch clone is behind the remote → docs are read as of the last sync; a later sync picks up changes. Not refreshed per run.

## Non-functional requirements
- **NFR-01** [performance] Assembling the project context, all reads and token estimates included, shall add at most 500 ms to a run for 20,000 tokens of documents on a local disk. (Sources: IN-01)
- **NFR-02** [limits] Per document 8,000 estimated tokens; per run 20,000 estimated tokens per prompt; 50 paths per agent and per skill; 1000 listed documents per repo; 2 MB per file. Map-reduce repeats the section per chunk (existing reviewer-core behaviour), which multiplies billed tokens. (Sources: IN-07, IN-09)
- **NFR-03** [security] The API only reads documents: no route writes into the clone. Every read goes through clone containment with symlinks rejected. The API keeps its loopback-only, no-auth posture. (Sources: IN-06, root CLAUDE.md)
- **NFR-04** [observability] Token counts use the server's existing tokenizer estimate and are labelled "≈" in the UI, because the provider's tokenizer may differ. (Sources: IN-06)
- **NFR-05** [accessibility] Reordering works by keyboard (Move up / Move down), checkboxes have accessible names with the path, and type badges and statuses carry text, not colour alone. (Sources: IN-11, D-09)
- **NFR-06** [i18n] All new UI strings come from `messages/<locale>/*.json`. (Sources: client CLAUDE.md)
- **NFR-07** [reliability] Problems with project context (missing, unreadable, over budget, no clone) never fail a review run. (Sources: IN-09)

## Module contracts
| ID | Producer → consumer | Channel | Data (fields, shape) | New / changed / existing | ACs |
|----|---------------------|---------|----------------------|--------------------------|-----|
| C-01 | server → client | `GET /repos/:id/project-docs` | `{ docs: { path: string, type: 'specs'\|'docs'\|'insights'\|'other', tokens: number }[], globs: string[], truncated: boolean, reason?: 'not_cloned' }` | new route + shared zod contract | AC-001–AC-008, AC-020, AC-038, AC-039 |
| C-02 | server → client | `GET /repos/:id/project-docs/content?path=<repo-relative>` | `{ path, type, tokens, content: string }`; 400 / 404 per AC-010 / AC-011 | new route + shared contract | AC-009–AC-011, AC-033, AC-035 |
| C-03 | client → server | `GET` / `PUT /agents/:id/context` | `{ paths: string[] }` (ordered, ≤ 50, unique); GET also returns `inherited: { path, skills: { id, name }[] }[]` | new route + shared contract | AC-023–AC-025, AC-032, AC-040 |
| C-04 | client → server | `GET` / `PUT /skills/:id/context` | `{ paths: string[] }` (ordered, ≤ 50, unique) | new route + shared contract | AC-050–AC-053, AC-040 |
| C-05 | server (run executor) → reviewer-core | `ReviewInput` / `PromptParts` project docs field (today `specs?: string[]`) | ordered `{ path: string, content: string }[]` so the block can carry the path line; `PromptAssembly.specs` stays the rendered block | changed (reviewer-core public API via `src/index.ts`; `INJECTION_GUARD` text changes; specs `prompt-and-structured-output.md` P-rules and `review-contract.md` updated) | AC-063–AC-067 |
| C-06 | server → client | `RunTrace` in `run_traces.trace` via `GET /runs/:id/trace` | existing `specs_read: string[]`; new optional `project_context?: { path, sources: ({ kind: 'agent' } \| { kind: 'skill', id, name })[], tokens: number, status: 'included'\|'truncated'\|'missing'\|'unreadable'\|'skipped_budget', reason?: string }[]`; new optional `project_context_tokens?: number` | changed (optional fields; old traces still parse) | AC-080–AC-086 |
| C-07 | operator → server | server env, parsed into `AppConfig` | ordered list of search globs; default `**/{specs,docs,insights}/**/*.md` | new config field | AC-001, AC-002, AC-039 |
| C-08 | server → client | `GET /project-docs/usage` | `{ path, agents: { id, name }[], skills: { id, name }[] }[]`, one entry per attached path in the workspace (paths are shared across repos) | new route + shared contract | AC-102, AC-103 |
| C-08 | server ↔ DB | persistence of ordered path lists per agent and per skill | `(owner, position, path)`; not part of agent/skill version snapshots | new storage | AC-023, AC-024, AC-051, AC-052 |

Shared-contract changes (C-01–C-04, C-06) land in `server/src/vendor/shared` and are mirrored into `client/src/vendor/shared`; the client imports them as types only (client INSIGHTS). `reviewer-core` consumes the server copy through its alias, so C-05/C-06 compile there with no copy. `mcp/` gets no change.

## Inputs and provenance
| ID | Kind | Reference | What it contributed |
|----|------|-----------|---------------------|
| IN-01 | user request | chat message 2026-12-06 (pasted feature brief) | manual selection only, reader + glob, Context tab, skill section, paths in metadata, untrusted `## Project context`, trace `specs_read` + tokens, no LLM call, `api/`→`db/` verification |
| IN-02 | design PNG | `specs/project-context/project-context-page.png` | standalone Project Context page (deferred) |
| IN-03 | design PNG | `specs/project-context/agent-context-tab.png` | agent Context tab: checkbox, path, type badge, filter, Preview, drag handles, "2 of 7 attached", ≈ tokens, untrusted note |
| IN-04 | design PNG | `specs/project-context/skill-context-section.png` | skill "Project context to use", inheritance note, "Serializes as" |
| IN-05 | design PNG | `specs/project-context/run-trace.png` | trace "Specs read" row, Prompt assembly block "Project context — attached specs (untrusted)" |
| IN-06 | researcher report | server: `server/src/db/schema/agents.ts:9-62`, `schema/skills.ts:17-40`, `modules/agents/repository.ts:203-221`, `modules/reviews/run-executor.ts:54-305`, `platform/trace-builder.ts:34,54`, `vendor/shared/contracts/trace.ts:39-97`, `platform/contained-read.ts:5-24`, `adapters/git/simple-git.ts:269-286`, `repo-intel/pipeline/walk.ts:55-81`, `platform/config.ts:15-83`, `adapters/tokenizer/index.ts:11-37`, `modules/intent/service.ts:457-476` | agents/skills are workspace-scoped; skills linked by name order; `specs_read` placeholder always `[]`; contained read with 2 MB cap; default-branch `readFile`; hand-written walker, no glob lib; tokenizer port; env-based config |
| IN-07 | researcher report | reviewer-core: `src/prompt.ts:16-161`, `src/review/run.ts:44-192`, `specs/prompt-and-structured-output.md` P1–P9, `specs/review-contract.md` C1–C12 | existing `specs` → `## Project context` section and `spec-<i>` labels; `wrapUntrusted` escapes only `</untrusted>`, label unescaped; guard lacks docs; no spec caps; map-reduce repeats the prompt per file |
| IN-08 | researcher report | client: `app/agents/[id]/page.tsx:15-32`, `AgentEditor/constants.ts:11-14`, `SkillsTab.tsx:29-30`, `lib/hooks/skills.ts:111-130`, `app/skills/[id]/.../constants.ts:39-45`, `RunTraceDrawer/_components/TraceBody/TraceBody.tsx:37-106`, `lib/repo-context.tsx:48`, `vendor/ui/primitives/Markdown.tsx:5-52`, `vendor/ui/kit/Checkbox.tsx`, `e2e/specs/seed-fixtures.md` | `?tab=` URL state; Skills tab autosaves per toggle; trace drawer already renders `specs_read` and `prompt_assembly.specs`; active repo from URL → localStorage → first repo; safe Markdown renderer; no drag component; seeded repo has no clone |
| IN-09 | user answer | round 1 | repo-relative paths; default-branch clone; Project Context page out of scope; per-doc 8k + total 20k token caps |
| IN-10 | user answer | round 2 | agent docs first then skills, dedup; autosave, not versioned; globs in server env; deterministic tests + manual demo |
| IN-11 | user answer | round 3 | keep `specs_read`, add `project_context` array; drag + keyboard reorder; fixed `project-doc-<n>` label + path line + guard update; accepted UX-01–UX-04 |
| IN-12 | existing spec | `specs/intent-layer.md` (Git access for linked docs) | intent layer reads only docs linked from the PR text; same read primitives, different purpose — no overlap in behaviour |

Design findings from the analysis:
| ID | Kind | Design | Finding | Resolved in |
|----|------|--------|---------|-------------|
| D-01 | gap | IN-02 | Standalone page with edit/upload/coverage/chunks, rooted at `.devdigest/specs/`, conflicts with the specs/docs/insights glob | Non-goals, UX-06 |
| D-02 | contract | IN-03, IN-04 | Agents and skills are workspace-wide but docs belong to a repo | IN-09, AC-020, AC-031, C-03 |
| D-03 | corner case | IN-03 | Attached path absent in the reviewed or active repo | AC-031, AC-070, EC-01, EC-03 |
| D-04 | contract | IN-05 | Ref to read docs at is not stated (head vs default branch) | AC-061, Non-goals |
| D-05 | corner case | IN-04 | "Serializes as `## Project specifications`" differs from `## Project context` (IN-01, IN-05) | AC-054 (single heading `## Project context`) |
| D-06 | corner case | IN-03, IN-04 | Same doc attached to agent and skill; merge order undefined | AC-060, EC-02 |
| D-07 | gap | IN-03 | No size limits; map-reduce multiplies the section | AC-068, AC-069, AC-030, NFR-02 |
| D-08 | contract | IN-05 | Trace shows paths only; IN-01 requires token volume and the list | C-06, AC-081–AC-084 |
| D-09 | gap | IN-03 | Drag handles only; no keyboard reorder | AC-027, NFR-05 |
| D-10 | gap | IN-03, IN-04 | Preview control behaviour not shown | AC-033–AC-035, UX-04 |
| D-11 | corner case | IN-03 | No-repo / not-cloned / zero-docs states not shown | AC-008, AC-038, AC-039, AC-071 |
| D-12 | corner case | IN-03 | Many docs and long nested paths (`server/specs/…`) | AC-003, AC-007, EC-12, EC-13 |
| D-13 | UX | IN-03 | Token total covers only the agent's own docs, not inherited ones | AC-029, AC-032, UX-03 |
| D-14 | corner case | IN-04 | Skill shows version `v5`; whether context changes bump versions | AC-024, AC-052 |
| D-15 | contract | IN-05 | Delimiter label and guard wording for docs; label is not escaped | AC-010, AC-062–AC-066, AC-040 |
| D-16 | gap | IN-03, IN-04 | Loading, error and failed-save states not shown | AC-025, AC-035–AC-037, AC-053 |
| D-17 | corner case | IN-03 | Type badge when the path matches several or none of the roots | AC-004, AC-005 |
| D-18 | corner case | IN-03 | Two tabs editing the same list | EC-11 |
| D-19 | UX | IN-03 | Rows show filename + folder only; nested roots need the full path | AC-020, EC-13 |
| D-20 | gap | IN-03, IN-04 | Evals/Stats/CI tabs and "Run on evals" don't exist today | Non-goals |

## Untrusted inputs
| Input | Enters at | Sink | Required handling | ACs |
|-------|-----------|------|-------------------|-----|
| Document text (cloned repo content) | run executor read; C-02 | LLM prompt | own `project-doc-<n>` untrusted block, `</untrusted>` escaped, guard names docs as data, trusted preamble says docs cannot reduce findings | AC-063–AC-066 |
| Document text | C-02 | rendered DOM (preview drawer) | safe Markdown renderer: no raw HTML, only http(s)/mailto/relative links, inert images | AC-033 |
| Document path (from repo listing or user-sent PUT body / query) | C-02, C-03, C-04, run executor | filesystem path | relative only, no `..`/NUL, must match configured globs, contained in clone, symlinks rejected, ≤ 50 unique | AC-010, AC-011, AC-040, AC-062, AC-071 |
| Document path | C-06 trace, editor rows | rendered DOM | rendered as plain text, never as HTML or a link target | AC-083, AC-084 |
| Document path | prompt `path:` line | LLM prompt | inside the untrusted block, never in the delimiter label | AC-064 |
| Search globs (operator env) | C-07 | filesystem walk | parsed at boot; walk stays inside the clone | AC-001, AC-006 |

## UX proposals
- **UX-01** [accepted] "Not found" badge for attached paths missing in the active repo, detachable in place — keeps stale attachments visible. Cost: small. → AC-031.
- **UX-02** [accepted] Per-row ≈ token count in the list, not only the total. Cost: tokens in C-01. → AC-020.
- **UX-03** [accepted] Read-only "From skills" group on the agent Context tab, so the shown total equals what the run injects. Cost: medium (C-03 `inherited`). → AC-029, AC-032.
- **UX-04** [accepted] Preview opens a side drawer with the safe Markdown renderer, path, type and tokens; Escape closes. Cost: small. → AC-033, AC-034.
- **UX-05** [later] Mark an attached doc "changed in this PR" when the diff touches it, so the reviewer knows the injected text is the pre-PR version. Cost: medium.
- **UX-06** [accepted 2026-12-13, read-only part] Standalone Project Context page (design IN-02): browse the docs, "Used by N agents/skills", preview. Edit/upload/coverage need their own spec. → AC-100–AC-105.

## Open questions
- **Q-01** Should discovery honour `.gitignore`? Today's walker does not (no `ignore` package). Non-blocking: the default answer is no, so ignored-but-present `.md` files under the roots are listed. Affects AC-001. Decided by the user if it matters.
- **Q-02** Should map-reduce send the project context only once (e.g. only in a reduce or summary step) to cut billed tokens? Out of scope: today the engine repeats every section. Affects NFR-02 only. Decide in a later spec.
