# Insights — mcp

Maintained via the `engineering-insights` skill (`.claude/skills/engineering-insights/SKILL.md`); entry format and rules live there.

## What Works
<!-- approaches and solutions that proved effective here -->

## What Doesn't Work
<!-- dead ends and antipatterns, each with why it failed; the most valuable section -->
- **Give a tool-cancellation test a `setTimeout`-based `sleep`, not a no-op async one** — with a never-finishing run and `sleep: async () => {}`, the poll loop awaits only microtasks, so the client's `notifications/cancelled` is never processed and `extra.signal` never fires. Evidence: `test/tools.test.ts:258`. (2026-12-01)

## Codebase Patterns
<!-- unwritten conventions and architectural decisions, with the reason -->
- **Type pass-through enums from the API as `z.string()` in tool output/response schemas** — a closed `z.enum` turns any new server-side value (e.g. a new blast `reason`) into `Unexpected response … isError` until mcp/ is updated. Evidence: `src/api.ts` / `src/tool-schemas.ts` `reason: z.string().optional()`; `test/tools.test.ts` "future reason" case. (2026-12-01)

## Tool & Library Notes
<!-- dependency quirks, version-specific behaviour, CLI gotchas -->
- **Run the MCP Inspector CLI as `--cli npx tsx src/index.ts` from `mcp/`; `--strict` warnings about nullable fields are harmless** — nullable zod output fields are emitted as `type` arrays, which `--strict` reports as `type-union` portability warnings; it exits non-zero only on error-severity issues. Evidence: run output "Schema portability: 0 errors, 4 warnings across 2 tools."; Inspector 2.13.0 `clients/cli/build/index.js` (`type-union`, `warning`; `--strict` exits 6 on errors). (2026-12-01)
- **Return `structuredContent` on every non-error result of a tool with an `outputSchema` (SDK 1.32.2)** — `registerTool` throws `Output validation error: … has an output schema but no structured content was provided` otherwise; `isError` results skip output validation. Evidence: `node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js:247-255`. (2026-12-01)
- **After changing a tool, reconnect the `devdigest` server in Claude Code (`/mcp`) before testing it there; verify the new code with the Inspector CLI meanwhile** — the session keeps the stdio process it started, so `mcp__devdigest__get_blast_radius` still returned the old stub text. `DEVDIGEST_API_URL=http://127.0.0.1:13001 npx -y @modelcontextprotocol/inspector --cli npx tsx src/index.ts --method tools/call --tool-name get_blast_radius --tool-arg repo=acme/payments-api --tool-arg pr_number=482` ran the new handler. (2026-12-01)

## Recurring Errors & Fixes
<!-- exact error text → cause → fix -->

## Session Notes
<!-- one dated line per session that produced an entry above -->
- 2026-12-01 — wrote the module docs (`CLAUDE.md`, `docs/tools.md`) → 2 Tool & Library Notes (disabled-agent and reaped-run lessons live in `mcp/CLAUDE.md` Gotchas).

- 2026-12-01 — tests (83, in-memory MCP client + fake fetch) → no-op sleep starves client cancel.
- 2026-12-01 — `get_blast_radius` wired to `GET /pulls/:id/blast` → open-string pass-through enums, stale session MCP process.

## Open Questions
<!-- unverified hypotheses and unresolved items; move out once answered -->
