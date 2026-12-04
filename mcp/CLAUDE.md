# mcp — `@devdigest/mcp`

Stdio MCP server, a thin client of the local DevDigest API: list reviewer agents, run one on a PR, read its findings and the repo's conventions. It holds no state and no database access.

## Map

| Path | What |
|------|------|
| `src/index.ts` | entry: reads env, builds the API client, connects the stdio transport |
| `src/server.ts` | `createServer()` — `McpServer` plus the connect-time `INSTRUCTIONS` |
| `src/tools.ts` | the five tools: descriptions, handlers, annotations, run polling |
| `src/tool-schemas.ts` | zod input and output schemas of every tool |
| `src/api.ts` | `DevDigestApi` fetch client: route allow-list, loopback URL check, local response schemas |
| `src/poll.ts` | `waitForRun` — poll `GET /pulls/:id/runs` until terminal, timeout or abort |
| `src/resolve.ts` | `owner/name` → repo id, PR number → pull id, agent name or id → enabled agent |
| `src/errors.ts` | `toolOk` / `toolError`, `ToolFailure`, `mapError` (API error → text for the model) |
| `specs/` | the feature spec |
| `docs/` | tool catalogue, run behaviour, verification and registration |

## Stack (mcp-only)

npm (`package-lock.json`) · `@modelcontextprotocol/sdk` (`McpServer`, stdio transport) · zod 3 · tsx · vitest.

## Commands

Run in `mcp/`:

| Command | What |
|---------|------|
| `npm start` | `tsx src/index.ts` — the server on stdio |
| `npm run inspect` | MCP Inspector (UI) against the server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `vitest run` (`test/**/*.test.ts`) |

## Environment

| Variable | Default | Effect |
|----------|---------|--------|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:13001` | API base URL. Host must be `127.0.0.1`, `localhost` or `::1`, scheme http(s); otherwise the process prints the reason to stderr and exits 1 |
| `DEVDIGEST_RUN_TIMEOUT_MS` | `600000` | how long `run_agent_on_pr` waits for a run; a missing, zero or non-numeric value falls back to the default |

## Conventions

- **stdout is the MCP channel.** Log to stderr only (`console.error`); never `console.log`.
- **No imports from `server/`, `client/` or `reviewer-core/`.** The package runs on its own; API response shapes are narrow local zod schemas in `src/api.ts` (unknown keys are stripped, drift shows up at runtime as an `isError` result).
- **Every API call goes through `DevDigestApi.request`, which checks an allow-list.** Adding a route means adding it to `ALLOWED_ROUTES` in `src/api.ts`.
- Relative imports carry `.js`.
- Successful results carry `structuredContent` (matching the `outputSchema`) plus a JSON text block; failures are `isError` results with text written for the model, never a thrown protocol error.

## Gotchas

- The server starts without the API running; reachability is checked per tool call.
- `POST /pulls/:id/review` with `agentId` runs a disabled agent anyway, so `resolveAgent` in `src/resolve.ts` refuses disabled agents itself.
- `GET /repos/:id/pulls` may sync from GitHub when a token is configured, so it can be slow and writes cache rows; each request has a 30 s timeout.
- A 429 from the review start is mapped by HTTP status, not by body code.
- A run that ends `failed` with `error = null` is reported as interrupted (most likely an API restart).

## Pointers

- Read when adding or changing a tool, or when debugging a run (polling, timeout, cancel), or when verifying or registering the server: [docs/tools.md](docs/tools.md)
- Read when you need the requirements, decisions and task list behind this package: [specs/mcp-server.md](specs/mcp-server.md)
- Read before starting work here and update at the end of the task, via the `engineering-insights` skill: [INSIGHTS.md](INSIGHTS.md)
