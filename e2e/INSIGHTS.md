# Insights — e2e

Maintained via the `engineering-insights` skill (`.claude/skills/engineering-insights/SKILL.md`); entry format and rules live there.

## What Works
<!-- approaches and solutions that proved effective here -->

## What Doesn't Work
<!-- dead ends and antipatterns, each with why it failed; the most valuable section -->
- **After adding an Overview section, `scrollintoview` the exact control a flow clicks below it, not its enclosing section** — the PR Brief section pushed IntentPanel down and flow 09's `Edit` click was lost; `scrollintoview [data-testid="intent-panel"]` still failed (`✗ the intent edit form renders`), `scrollintoview [data-testid="intent-panel"] button` passed (likely the section top lands under the sticky PR header — unverified). Evidence: `flows/09-pr-intent.flow.json:15`. (2026-12-06)

## Codebase Patterns
<!-- unwritten conventions and architectural decisions, with the reason -->

## Tool & Library Notes
<!-- dependency quirks, version-specific behaviour, CLI gotchas -->
- **Click a link with `find text <text> click` (`--exact` in the sidebar), not `find role link click --name …`** — the role form failed for both a nav link and an `aria-label` link, while `find role button … --name` works. Evidence: `✗ … Command failed: agent-browser find role link click --name Eval Dashboard`; `flows/14-agent-evals.flow.json`. (2026-12-13)
- Matching `wait --text` against CSS-uppercased text → promoted to [specs/flow-format.md](specs/flow-format.md) F8. Evidence: `specs/flow-format.md:42`. (2026-11-20)

## Recurring Errors & Fixes
<!-- exact error text → cause → fix -->
- **`mise ERROR agent-browser is not provided by the active node@…` → every flow fails at `agent-browser open`** — the global CLI was installed under another node version than the one providing pnpm, and `mise exec node@<old>` breaks pnpm instead. Fix: point the runner at the binary directly — `AGENT_BROWSER_BIN=$(mise where node@<version-with-agent-browser>)/bin/agent-browser ./scripts/e2e.sh` (the env reaches `run.ts` through `npm test`) — or symlink it into a dir prepended to `PATH`, or reinstall agent-browser for the active node. Evidence: `run.ts:40` (`BIN = process.env.AGENT_BROWSER_BIN ?? "agent-browser"`), `../scripts/e2e.sh:163`; `agent-browser open about:blank`; `0/7 flows passed`. (2026-11-20)
- **Put `wait --text <PR title>` between `wait --url /pulls` and `find text <PR title> click`** — without it the click races the PR list render: `✗ open the PR row — Command failed: agent-browser find text Add rate limiting to public API endpoints click` (04 and 05 failed in 2 of 4 runs). Added to `flows/04-pr-findings.flow.json` and `05-pr-diff.flow.json` like 02/09/10/11; 2 full runs green since. (2026-12-01)

## Session Notes
<!-- one dated line per session that produced an entry above -->
- 2026-12-13 — agent evals flow 14 → link locator rule.
- 2026-12-06 — PR Brief flow 13 + flow 09 fix; full-run 429s fixed by `RATE_LIMIT_MAX` in `scripts/e2e.sh` → scroll-the-control rule.
- 2026-11-20 — self-check fixes → `file:line` evidence on all entries; agent-browser fix extended with `AGENT_BROWSER_BIN`.
- 2026-11-20 — dedupe → promoted the CSS-uppercase entry to `specs/flow-format.md` F8.
- 2026-11-20 — cost badge e2e step → CSS-uppercase text match, agent-browser node-version workaround, 05 flake question.
- 2026-12-01 — flow 11 blast radius + 04/05 flake fix → open question resolved into a Recurring Errors entry.

## Open Questions
<!-- unverified hypotheses and unresolved items; move out once answered -->
