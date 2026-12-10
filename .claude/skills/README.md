# Skills

Reusable AI skills that provide specialized knowledge and workflows. Canonical location is `.claude/skills/` with a symlink at `.cursor/skills/ → ../.claude/skills` for Cursor compatibility. Shared with the team via version control.

## Catalog

| Skill | Scope | Description |
|-------|-------|-------------|
| [onion-architecture](onion-architecture/SKILL.md) | Backend | `server/` layering: route → service → repository, adapters only via the Container, dependencies inward |
| [fastify-best-practices](fastify-best-practices/SKILL.md) | Backend | Fastify routes, plugins, JSON-schema validation, error handling |
| [drizzle-orm-patterns](drizzle-orm-patterns/SKILL.md) | Backend | Drizzle schema, queries, relations, transactions, migrations |
| [postgresql-table-design](postgresql-table-design/SKILL.md) | Backend | Postgres schema design, data types, indexing, constraints |
| [next-best-practices](next-best-practices/SKILL.md) | Frontend | Next.js App Router, RSC boundaries, data fetching, optimization |
| [react-best-practices](react-best-practices/SKILL.md) | Frontend | React anti-patterns, state management, hooks rules |
| [react-testing-library](react-testing-library/SKILL.md) | Frontend | General-purpose React Testing Library guide with Vitest |
| [client-layout](client-layout/SKILL.md) | Frontend | Where files go in `client/`: pages, `_components`, shared components, hooks, utils, messages, tests, import style (paired with `.claude/rules/client-layout.md`) |
| [zod](zod/SKILL.md) | Full-stack | Zod schema validation, parsing, error handling, type inference |
| [typescript-expert](typescript-expert/SKILL.md) | Full-stack | Type-level programming, performance, tooling, migrations |
| [security](security/SKILL.md) | Full-stack | OWASP Top 10:2025, auth, injection, uploads, secrets |
| [mermaid-diagram](mermaid-diagram/SKILL.md) | Shared | Mermaid diagrams in markdown (flowcharts, sequence, ERD, …) |
| [pr-self-review](pr-self-review/SKILL.md) | Shared | Before push/PR: reviews all local changes (commits not in the base, default `origin/main`, + working tree) with `general-purpose` reviewers routed by diff to the client/server skills; a critical finding blocks `git push` / `gh pr create|merge` via the `guard-pr.sh` hook |
| [create-pr](create-pr/SKILL.md) | Shared | Opens/updates a PR into a destination branch (default `main`): commits leftovers, fixes unpushed commit types, merges the destination on predicted conflicts, flags oversized/mixed PRs, writes the description; push is gated by the `pr-self-review` hook |
| [spec-creator](spec-creator/SKILL.md) | Shared | SDD spec (what/why, no plan) for one feature: EARS acceptance criteria, module contracts, provenance, untrusted inputs, UX proposals; analyses design PNGs / claude.ai artifacts and asks the user about every gap; writes only into `specs/` folders; `implementation-planner` plans from the `approved` spec |
| [workflow-retro](workflow-retro/SKILL.md) | Shared | Retro of one feature's pass through the SDD workflow across all its sessions: the `ledger-hook.sh` PostToolUse hook appends each step to the committed `<specs-dir>/<slug>.ledger.jsonl`, `digest.mjs` turns it plus the transcripts into metrics, the skill writes `<slug>.retro.md` with findings and proposed workflow changes |
| [engineering-insights](engineering-insights/SKILL.md) | Shared | Root (cross-module) + per-module INSIGHTS.md: read before work, record non-obvious findings after |

## Agents

Project subagents and their catalog live in [`.claude/agents/`](../agents/README.md).

## What Are Skills?

Skills are modular packages that extend the AI agent with specialized knowledge and workflows. Unlike rules (always applied) or agents (invoked for specific tasks), skills are loaded on-demand when the agent determines they're relevant.

### Skills vs Rules vs Commands vs Agents

| Type | Scope | Loaded | Purpose |
|------|-------|--------|---------|
| **Rules** (`.claude/rules/*.md`) | Project conventions | Always or by file pattern | Persistent guardrails |
| **Commands** (`.md`) | User actions | On `/command` invocation | Slash commands |
| **Skills** (`.md`) | Domain knowledge | On-demand by agent | Specialized knowledge |
| **Agents** (`.md`) | Workflows | Via Task tool | Subagent orchestration |

## Creating New Skills

Each skill has:

- `SKILL.md` — Main skill file with rules and conventions (required)
- `examples.md` — Code examples showing good/bad patterns (recommended)
- `references.md` — Sources and rationale (optional)
