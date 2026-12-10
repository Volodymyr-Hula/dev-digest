# Agents

Project subagents for Claude Code. Each `*.md` here with YAML frontmatter (`name`, `description`, `tools`, `model`, …) is one agent; Claude Code picks it by `description` or by name through the Agent tool. Skills they preload come from [`.claude/skills/`](../skills/README.md).

Restart the Claude Code session after adding or renaming an agent: live loading is unreliable (root `INSIGHTS.md`, Tool & Library Notes).

## Catalog

| Agent | Model | Description |
|-------|-------|-------------|
| [researcher](researcher.md) | sonnet | Read-only research of the codebase and the web; every finding cites `file:line` or a fetched URL + section |
| [implementation-planner](implementation-planner.md) | opus | From an `approved` `spec-creator` spec: grounded design + ordered plan in `<slug>.plan.md` next to the spec. Without a spec: combined spec + plan in `<module>/specs/<slug>.md` (root `specs/` when 2+ modules) |
| [brainstorm](brainstorm.md) | opus | Read-only option comparison before implementation: distinct options incl. baseline, must-have gates, reasoned scores, verdict + premortem |
| [architecture-reviewer](architecture-reviewer.md) | opus | Read-only review of local changes for layer boundaries, coupling, leaking abstractions; backed by the onion greps and `server/`/`client/` `.dependency-cruiser.cjs`; CLEAN/ISSUES |
| [security-reviewer](security-reviewer.md) | opus | Read-only, no-network audit of local changes for exploitable issues (source→sink, deployment-adjusted severity, confidence ≥0.8); preloads `security`; PASS/BLOCK |
| [plan-verifier](plan-verifier.md) | opus | Read-only check of finished changes against a given spec/plan: traceability table, scope creep, deviations, missing tests; runs no tests; PASS/PASS-WITH-GAPS/FAIL |
| [implementer](implementer.md) | sonnet | Implements one task (text or a plan) in source only — no tests, docs, specs, migrations, manifests or lockfiles; runs the touched packages' typecheck + unit tests; reports changes, checks, follow-ups |
| [test-writer](test-writer.md) | sonnet | Writes tests only (colocated client tests, `server/test/`, `reviewer-core/test/`, e2e flows + their coverage/seed-fixture rows), runs them (incl. `./scripts/e2e.sh`); a test exposing a real bug stays red and is reported |
| [doc-writer](doc-writer.md) | sonnet | Updates Markdown under the five `docs/` folders (never `docs/agent-prompts/`), every statement grounded in code read in the run; reports stale text outside its scope |

Scopes (which paths an agent may write, read-only Bash for reviewers) are instructions in each agent file, not enforced by hooks: the PreToolUse guard hooks were removed on 2026-11-27 because they cost more turns than they prevented (see root [`INSIGHTS.md`](../../INSIGHTS.md)). The agent's `permissionMode` is not relied on: it inherits the session's auto mode. Every agent is independent — none calls another (`Agent` and `Skill` are disallowed; skills come only via `skills:` preload) or needs another agent's run as input. One file-level handoff exists: `implementation-planner` accepts an `approved` spec written by the `spec-creator` skill.

## SDD flow

`spec-creator` (skill) → user approves the spec → `implementation-planner` → `implementer` → `test-writer` → `doc-writer` → `plan-verifier` ∥ `architecture-reviewer` ∥ `security-reviewer` → `pr-self-review` (skill) → `/workflow-retro <slug>` (skill).

Pass the spec or plan path in every agent prompt: the `workflow-retro` ledger hook attributes a step to a feature by that path, and falls back to the last feature seen when it is missing (see [`workflow-retro`](../skills/workflow-retro/SKILL.md)).
