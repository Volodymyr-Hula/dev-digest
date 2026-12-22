---
name: unit-testing
description: >-
  Rules for writing plain unit tests (`*.test.ts` / `*.test.tsx`, not `*.it.test.ts` and not e2e
  flows) in client/, server/test/, reviewer-core/test/ and mcp/ — fixed clock, cleanup after each
  test, mocking only I/O boundaries, LLM only through the fake provider, no snapshots of dynamic
  output, and an expected-behaviour comment before every assertion. Use whenever writing, extending
  or reviewing a unit test in this repo, even if the request only says "add a test for X".
---

# Unit testing rules

Scope: ordinary vitest unit tests — `*.test.ts(x)`. DB-backed integration tests (`*.it.test.ts`)
and e2e flows (`e2e/flows/*.flow.json`) have their own rules in `TESTING.md` and `e2e/specs/`.
Which suite to use, file naming and run commands: root `TESTING.md` and root `CLAUDE.md` (Naming).

## 1. Fixed clock

A test never depends on the real current time.

- Anything that reads "now" (`Date.now()`, `new Date()`, relative labels like "3 min ago",
  staleness, timeouts, polling) runs under fake timers with a fixed date:

  ```ts
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
  });
  ```

- Advance time explicitly (`vi.advanceTimersByTime(ms)`, `await vi.advanceTimersByTimeAsync(ms)`),
  never with real `setTimeout` sleeps or `waitFor` loops that rely on wall-clock time.
- Fixture timestamps are literal ISO strings in UTC (`'2026-11-20T00:00:00Z'`), not values computed
  from `Date.now()`.
- With React Testing Library + `userEvent` under fake timers, pass
  `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`. If only timers must be faked (not
  `Date`), narrow it: `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })`.

## 2. Cleanup after each test

Every test leaves the process as it found it; tests pass in any order and in isolation.

- Restore what you changed in `afterEach`, not at the end of the test body (a failing assertion
  skips the rest of the body):
  - fake timers → `vi.useRealTimers()`;
  - spies and mocks → `vi.restoreAllMocks()`;
  - `vi.stubGlobal` / `vi.stubEnv` → `vi.unstubAllGlobals()` / `vi.unstubAllEnvs()`;
  - temp dirs → `await rm(dir, { recursive: true, force: true })`;
  - client renders → `cleanup()` from `@testing-library/react`.
- Create fresh state in `beforeEach` (a new mock instance, a new `mkdtemp` dir, a new
  `QueryClient`); never share mutable objects between tests through module-level variables that
  tests mutate.
- No `.only`, and no `.skip` left behind without a reason in a comment.

## 3. Mock only I/O boundaries

Replace only what leaves the process: network (`fetch`, GitHub, LLM), git, filesystem outside a
temp dir, the database, the clock, randomness. Run the real code for everything in between.

- Server and reviewer-core: use the port mocks in `server/src/adapters/mocks.ts`
  (`MockGitHubClient`, `MockGitClient`, `MockCodeIndex`, `MockEmbedder`, `MockSecretsProvider`,
  `MockRemoteFetcher`, …) injected through the port / Container overrides. Don't add a
  `vi.mock` of your own module.
- Client: mock `fetch` (the boundary under `apiFetch`); render the real component, hooks and
  `@devdigest/ui` components.
- mcp: a fake `fetch` standing in for the API.
- Filesystem: a real `mkdtemp(join(tmpdir(), 'devdigest-…'))` dir instead of mocking `fs`.
- Never `vi.mock` a sibling service, repository, helper or child component to make the test
  easier — that tests the mock, not the code. If a unit can't be tested without it, report the
  missing seam instead.
- Assert observable results (return values, HTTP status/body, rendered text and roles, calls
  recorded on the boundary mock), not private internals.
- No tautologies: don't assert only what the mock was told to return, and don't recompute the
  expected value with the implementation's own logic. Derive expectations from the contract or spec.

## 4. LLM only through the fake provider

No test calls a real model, needs an API key or touches the network for an LLM.

- Use `MockLLMProvider` from `server/src/adapters/mocks.ts` (reviewer-core imports it from
  `../../server/src/adapters/mocks.js`):

  ```ts
  const llm = new MockLLMProvider('openai', { structured: fixture });
  // per-schema answers: { structuredBySchema: { Review: reviewFixture } }
  // plain completion:   { completionText: '…' }
  ```

- Fixtures must satisfy the request's zod schema — the mock `safeParse`s them and throws
  otherwise. To test the "model returned garbage" path, make that failure explicit in the test.
- Assert what the code did with the model's answer (grounded findings, persisted rows, events);
  use `llm.calls` only to check what was sent to the model (prompt parts, schema name, model id).
- Never instantiate `OpenRouterProvider` or a real SDK client in a unit test.

## 5. No snapshots of dynamic output

- Don't use `toMatchSnapshot` / `toMatchInlineSnapshot` for output that contains anything that
  varies: timestamps, durations, ids/UUIDs, random values, absolute paths, costs, token counts,
  ordering from a `Set`/`Map`/DB, or LLM text.
- Assert the specific fields that matter instead: `toEqual` on a selected shape,
  `toMatchObject`, `expect.any(String)` for ids, role/text queries for rendered UI.
- A snapshot is acceptable only for small, fully deterministic, stable output (for example a
  generated static string with no dynamic parts) and only when a field-level assertion would be
  less readable. Never update a snapshot just to turn a test green.

## 6. Expected-behaviour comment before every assertion

Each `expect` (or tight group of `expect`s checking one fact) is preceded by a one-line comment
saying what behaviour is expected and why, in terms of the contract — not a restatement of the
code.

```ts
const outcome = await reviewPullRequest({ systemPrompt, model: 'gpt-4.1', diff, llm, task });

// The finding that cites a line outside the diff is dropped by grounding.
expect(outcome.dropped).toHaveLength(1);

// Score comes from the surviving findings (one CRITICAL ⇒ 100 − 35), not the model's own 38.
expect(outcome.review.score).toBe(65);
```

Bad: `// check findings`, `// expect 2`, `// should work`.

## Self-check

Before finishing a unit test:

1. Nothing reads the real clock; fake timers are set in `beforeEach` and restored in `afterEach`.
2. Every global, spy, env var, timer and temp dir changed by the test is restored in `afterEach`.
3. Only I/O boundaries are mocked; no `vi.mock` of the project's own modules.
4. Any LLM interaction goes through `MockLLMProvider` with schema-valid fixtures.
5. No snapshot covers dynamic output.
6. Every assertion has an expected-behaviour comment above it.
7. The test passes when run alone and in the full file (`vitest run <path>`).
