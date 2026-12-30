# Insights — client

Maintained via the `engineering-insights` skill (`.claude/skills/engineering-insights/SKILL.md`); entry format and rules live there.

## What Works
<!-- approaches and solutions that proved effective here -->

## What Doesn't Work
<!-- dead ends and antipatterns, each with why it failed; the most valuable section -->
- **Don't size an auto-growing `<textarea rows={n}>` inside a `display:flex` row that has `maxHeight` — give it an explicit `height` and `alignItems:"flex-start"`** — the default `align-items: stretch` stretches the textarea to the clamped box height (520px), so with `overflowY:hidden` every line past ~25 was silently cut off while the line-number gutter kept counting. Evidence: `src/app/skills/[id]/_components/SkillEditor/_components/ConfigTab/_components/BodyEditor/styles.ts` `textareaHeight`; imported 504-line skill showed only 25 lines. (2026-11-24)
- **Don't pair `borderColor`/`borderWidth` with `borderLeft*` in an inline style that changes on rerender — use the four per-side longhands** — `borderColor`/`borderWidth` are shorthands too; React logs `Updating a style property during rerender (borderColor) when a conflicting property is set (borderLeftColor)` once the value toggles (e.g. on focus). Evidence: `src/components/finding-card/styles.ts:5-16`. (2026-11-20)

## Codebase Patterns
<!-- unwritten conventions and architectural decisions, with the reason -->
- **Host checkboxes in an own popover, not in the `@devdigest/ui` `Dropdown`** — it closes on every item click and ignores Escape. Pattern: `pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.tsx` (outside click, Escape returns focus to the trigger). Evidence: `src/vendor/ui/kit/Dropdown.tsx`. (2026-12-24)
- **For stacked layers without `FocusModal`, let the outer layer listen for Escape on `window` and check `e.defaultPrevented`, and the inner one on `document` with `preventDefault()`** — `window` runs after every `document` listener, so one Escape closes one layer whatever the mount order. Evidence: `src/components/run-trace-drawer/RunTraceDrawer.tsx`, `_components/PromptBlock/PromptBlock.tsx`. (2026-12-24)
- **Use `lib/hooks/project-context.ts` and the `projectContext` messages for project docs, never `useContextFiles` / `useReindexContext` (`lib/hooks/core.ts:123-136`) or `messages/en/context.json`** — those are starter leftovers for a `.devdigest/specs` page: `GET /repos/:id/context` and `…/context/reindex` have no server route. Evidence: `curl localhost:13001/repos/<id>/context` → 404; `grep -rn "/context'" server/src/modules --include=routes.ts`. (2026-12-13)
- **Rank open modals by DOM containment, not by mount order** — a nested component's effects run before its parent's, so when both mount in one commit the "last opened" modal is the outer one and Escape closes the wrong one. Evidence: `src/components/focus-modal/FocusModal.tsx` `isTopmost`. (2026-12-13)
- **Grep `../../` yourself in a new `src/components/<x>/_components/*`** — depcruise `no-climb-out-of-component-folder` covers only `src/app` parents, so a climb out of a shared component's child passes; import through `@/components/<x>/…`. Evidence: `.dependency-cruiser.cjs:69`. (2026-12-13)
- **From a route `_components/X/` folder, import the route's `constants.ts`/`helpers.ts` through the alias (`@/app/repos/[repoId]/onboarding-tour/constants`), not `../../constants`** — the relative form trips depcruise `no-climb-out-of-component-folder`; the bracketed alias resolves in tsc, vitest and depcruise. Evidence: `src/app/repos/[repoId]/onboarding-tour/_components/*`; `client/.dependency-cruiser.cjs` climbOut rule. (2026-12-06)
- **Name a `@devdigest/ui` `Checkbox` through its `label` slot (visually hidden span), and add your own Escape handler to `Drawer`** — `kit/Checkbox.tsx` takes no `aria-label`, and `kit/Drawer.tsx` has no keydown handling. Evidence: `src/vendor/ui/kit/Checkbox.tsx:12-44`, `src/vendor/ui/kit/Drawer.tsx`; `src/components/project-docs-picker/_components/{DocRow,DocPreviewDrawer}`. (2026-12-06)
- **Don't `toast.error` a failed mutation in a component — the global `MutationCache.onError` already toasts every mutation error** (`src/lib/providers.tsx:41`). A local toast shows the message twice. In a `catch`, only handle what the global toast can't: field errors (409 → name field), keeping a form/editor open (return a success flag). A `catch` with no toast is not "swallowing" the error. Evidence: duplicate toasts removed in `190aab1`. (2026-11-24)
- **Pass `retryLabel={t(…)}` whenever you give `ErrorState` an `onRetry`** — the design-system default is a hard-coded English "Retry" (`src/vendor/ui/primitives/ErrorState.tsx`), so a page that must take all its text from `messages/en/*.json` leaks an untranslated string otherwise. Pages written before the prop existed still use the default. (2026-11-24)
- **Don't plot eval-style metrics with the `@devdigest/ui` `LineChart` defaults** — `yMin` is 0.6, so lower values leave the plot, and a missing value is drawn as 0 (`?? 0`) instead of a gap. Evidence: `src/vendor/ui/charts/LineChart.tsx`. (2026-12-13)

## Tool & Library Notes
<!-- dependency quirks, version-specific behaviour, CLI gotchas -->
- **Don't use `EmptyState`'s `cta` for navigation** — it is always a `<button>` with a Plus icon; put a `Link` into `body` instead. Evidence: `src/vendor/ui/primitives/EmptyState.tsx`; `src/app/ci-runs/_components/CiRunsView/CiRunsView.tsx`. (2026-12-24)
- **Use RTL's `waitFor`, not `vi.waitFor`, in component tests, and guard `localStorage`** — `vi.waitFor` is not wrapped in `act` (`An update to CiRunsView inside a test was not wrapped in act(...)`); on Node 26 `localStorage` is undefined in vitest (`Cannot read properties of undefined (reading 'clear')`). (2026-12-24)
- **Filter vitest by component name, not by a path with `[id]`** — brackets in a path filter match nothing (0 files run, no useful error); `pnpm exec vitest run CompareModal` works. (2026-12-13)
- **Don't use the `@devdigest/ui` `Sparkline` for a 0..1 metric** — it scales to the series' own min..max and divides by zero for one point; use `RecallSparkline` (fixed scale). Evidence: `src/vendor/ui/charts/Sparkline.tsx:18-22`; `src/app/eval/_components/AgentEvalTable/_components/RecallSparkline/`. (2026-12-13)
- **Give the body of a `Modal`/`FocusModal` its own padding (`18px 24px`)** — `Modal` pads only its header and footer, so unpadded content touches the frame; jsdom tests can't see it. Evidence: `src/vendor/ui/kit/Modal.tsx`; `CompareModal/styles.ts` before the fix. (2026-12-13)
- **Assign the `navigator.clipboard` mock AFTER `userEvent.setup()`** — `setup()` installs its own clipboard stub, so a mock defined earlier sees 0 `writeText` calls. Evidence: `onboarding-tour/_components/RunSteps/RunSteps.test.tsx`. (2026-12-06)
- **Under vitest fake timers use `fireEvent` inside `act(async …)` + `vi.advanceTimersByTimeAsync`, not `userEvent.click`** — RTL's async wrapper awaits a faked `setTimeout`, so the click hangs (`Test timed out in 5000ms`); settle react-query with `advanceTimersByTimeAsync(50)`, not 0. Evidence: `RunSteps.test.tsx`, `OnboardingTourView.test.tsx` poll test. (2026-12-06)
- **Don't wrap `MermaidDiagram` in a `role="img"` element — pass `labelledBy`** — `MermaidDiagram` returns `null` for an invalid diagram, so an outer wrapper leaves an empty image in the a11y tree. Evidence: `src/components/mermaid-diagram/MermaidDiagram.tsx` `labelledBy` prop; `ArchitectureSection.test.tsx` AC-042 cases. (2026-12-06)
- **Use `!` on indexed values in client tests (`items[0]!`)** — `tsconfig` has `noUncheckedIndexedAccess`, so vitest passes but `pnpm typecheck` fails with `TS2532: Object is possibly 'undefined'`. Evidence: `BlastGraph/helpers.test.ts(33,12)` first typecheck run. (2026-12-01)
- **Query a `SectionLabel` block by its section `aria-label` (`getByRole('region', { name })`), not by heading** — `SectionLabel` renders no heading element and CSS-uppercases the text (`src/vendor/ui/primitives/SectionLabel.tsx:22`), so `getByRole('heading')` finds nothing. Evidence: `BlastRadiusPanel.test.tsx` first run `Unable to find role="heading" with name 'Blast radius'`. (2026-12-01)
- **Don't use `toHaveBeenCalledExactlyOnceWith` — vitest 2.1 lacks it; write `toHaveBeenCalledTimes(1)` + `toHaveBeenCalledWith(…)`** — it fails at runtime with `Error: Invalid Chai property: toHaveBeenCalledExactlyOnceWith`. Evidence: PR Brief client tests, first run. (2026-12-06)
- **Mock `Element.prototype.scrollIntoView` in any test that renders a `FileCard` with a `target`** — jsdom has no `scrollIntoView` and FileCard calls it in an effect; use `src/test/scroll.ts`. Evidence: `src/components/diff-viewer/FileCard/FileCard.tsx`; `FileCard.test.tsx`, `DiffTab.test.tsx`, `page.test.tsx`. (2026-12-06)

## Recurring Errors & Fixes
<!-- exact error text → cause → fix -->
- **After moving a file that has a depcruise known violation, fix the import instead of re-baselining** — the baseline is keyed by path, so the moved violation turns into a new error (`FindingCard.test.tsx` → `../../../messages/en/prReview.json`); use `IntlWrapper` from `@/test/intl` and drop the stale baseline rows. Evidence: `.dependency-cruiser-known-violations.json`; `src/components/finding-card/FindingCard.test.tsx`. (2026-11-27)
- **In a `src/components/*` component, call `useTranslations` for a non-`shell` namespace only inside a child that renders when needed** — `src/test/smoke.test.tsx` provides only `{ shell }`, so a top-level `useTranslations("prReview")` logs `MISSING_MESSAGE` even when no text is used. Add every new namespace to `testMessages` in `src/test/intl.tsx` too, or tests that use `IntlWrapper` log the same error. Evidence: `src/components/diff-viewer` `FindingDot` / `SeverityLineLabel`; `FileCard/_components/TargetNotice` + `brief` in `src/test/intl.tsx:19`. (2026-11-27, 2026-12-06)
- **Read uploaded files with `FileReader` (`readFileBytes` in `ImportSkillModal/helpers.ts`), not `File#arrayBuffer()`** — jsdom's `File` has no `arrayBuffer`, so component tests fail with `TypeError: file.arrayBuffer is not a function`; `FileReader.readAsArrayBuffer` works in jsdom and browsers. Evidence: `ImportSkillModal.test.tsx` first run. (2026-11-24)
- **Import only types (`import type`) from `@devdigest/shared` in client code; mirror small runtime rules locally** — the vendored barrel re-exports with `.js` specifiers that Next's bundler cannot resolve, so a value import (e.g. a zod schema) passes `pnpm typecheck` and `pnpm test` but the page 500s in `next dev` with `Module not found: Can't resolve './contracts/findings.js'` (`src/vendor/shared/index.ts:17`). Only the e2e stack / browser catches it. Pattern: `isValidSkillName` in `src/lib/skill-meta.ts` mirrors `SkillName`, with a parity test against the contract (`skill-meta.test.ts`). Evidence: `scripts/e2e.sh` log, `GET /skills 500`. (2026-11-24)
- **Use `getAllByText`/`queryAllByText` for an agent name in tests that render an open `ReviewRunAccordion`** — the name shows in the accordion header and again in `VerdictBanner` (`agentName`), so `getByText` throws `Found multiple elements with the text`. Evidence: `src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/ReviewRunAccordion.tsx:93` (header) + `VerdictBanner/VerdictBanner.tsx:46-50` (badge). (2026-11-20)

## Session Notes
<!-- one dated line per session that produced an entry above -->
- 2026-12-24 — multi-agent review UI (SPEC-05) → popover instead of Dropdown, Escape layering; obsolete drawer-styles entry removed.
- 2026-12-24 — Export to CI (wizard, CI tab, CI Runs) → EmptyState cta, waitFor / localStorage in tests.
- 2026-12-13 — Project Context page (SPEC-01 US-07) → dead starter context hooks.
- 2026-12-13 — agent evals UI (SPEC-04 implementation) → Modal padding, Sparkline scale, bracket filters, shared-component climbs, nested modal order.
- 2026-12-13 — agent evals spec + plan (SPEC-04) → LineChart axis and null handling.
- 2026-12-06 — PR Brief section + Files-changed target line → testMessages namespace, vitest 2.1 matcher, scrollIntoView mock.
- 2026-12-06 — onboarding tour page (SPEC-02) → route-constants alias, clipboard mock order, fake-timer clicks, MermaidDiagram a11y wrapper.
- 2026-12-06 — project-context review fixes (SpecsRead own styles) → sibling-baseline climb trap.
- 2026-12-06 — project context picker + Context tabs + trace Specs read → Checkbox naming / Drawer Escape.
- 2026-11-27 — Smart Diff (groups, finding dots, inline FindingCard, FindingCard moved to `src/components/finding-card`) → MISSING_MESSAGE in shared components; depcruise baseline after a move.
- 2026-11-24 — pr-self-review fixes (SkillCard move, userEvent tests, modal errors) → global mutation toast rule.
- 2026-11-24 — conventions page states, evidence links, multi-skill modal, trace skills row → `ErrorState` `retryLabel`.
- 2026-11-24 — long imported skill clipped in BodyEditor → flex-stretch textarea rule.
- 2026-11-24 — inline form validation, tag autocomplete, skill import modal, version activation → FileReader over `File#arrayBuffer` in tests.
- 2026-11-24 — Skills Lab UI (/skills, editor tabs, agent Skills tab) → type-only import rule for `@devdigest/shared`.
- 2026-11-20 — FindingCard border style rerender warning → per-side longhand rule.
- 2026-11-20 — split severity counter row from filter buttons, Dismiss→Reject label → `file:line` evidence on the duplicate agent-name entry.
- 2026-11-20 — severity counters + filter on PR page, timeline, PR list → duplicate agent-name test query.
- 2026-12-01 — Blast radius panel (tree, SVG graph, degraded badge + resync watch, prior PRs) → noUncheckedIndexedAccess in tests, SectionLabel query.

## Open Questions
<!-- unverified hypotheses and unresolved items; move out once answered -->
