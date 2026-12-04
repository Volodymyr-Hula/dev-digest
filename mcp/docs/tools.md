# MCP tools

The `devdigest` server exposes five tools over stdio. It calls only the local DevDigest API and keeps no state. Code: [`src/tools.ts`](../src/tools.ts) (handlers), [`src/tool-schemas.ts`](../src/tool-schemas.ts) (schemas), [`src/api.ts`](../src/api.ts) (HTTP client), [`src/poll.ts`](../src/poll.ts) (run polling).

## Result and error contract

- Success: `structuredContent` (matches the tool's `outputSchema`) plus a text block with the same object as JSON. `get_conventions` adds a second text hint when the list is empty.
- Failure: an `isError` result with one text block written for the model; nothing is thrown as a protocol error.
- `repo` is `owner/name` as imported in DevDigest (matched case-insensitively against `GET /repos`); `pr_number` is a positive integer.
- Errors common to every tool (`mapError` in [`src/errors.ts`](../src/errors.ts)):

| Cause | Message says | Next step it suggests |
|-------|--------------|-----------------------|
| API not reachable | cannot reach the API at the configured URL | start the stack with `./scripts/dev.sh`, retry |
| HTTP 429 (review start) | rate limit hit, 10 review starts per minute | wait about a minute |
| other non-2xx | route, HTTP status, envelope `error.message` | none |
| response fails the local zod schema | unexpected response, route, status, first issue | none |
| repo not imported | repo is not imported, lists up to 10 imported repos | import it in the DevDigest UI |
| PR not in the synced list | PR is not synced | open the repo in DevDigest so PRs sync (needs a GitHub token), retry |

## Tools

### `list_agents`

- **When:** the user names a reviewer agent or asks which exist; call first to get exact names for `run_agent_on_pr`.
- **Input:** none.
- **Output:** `agents[]` of `{ id, name, description, enabled, model }`.
- **Annotations:** `readOnlyHint: true`, `openWorldHint: false`.

### `run_agent_on_pr`

- **When:** the user asks DevDigest to review a PR with a specific agent. It starts one run and waits for it.
- **Input:** `repo`, `pr_number`, `agent` (an agent name, case-insensitive, or its id).
- **Output:** `{ run_id, agent_name, status: 'done', verdict, score, counts: { critical, warning, suggestion }, findings_count, duration_ms }`. Counts exclude dismissed findings. Call `get_findings` for the findings themselves.
- **Errors and next step:**
  - unknown agent: lists the valid agent names;
  - disabled agent: refused locally, lists the enabled agents (the API itself would run it);
  - run failed or cancelled: `Run <id> <status>: <error>`; with no error text it says the run was interrupted (most likely an API restart) and to retry;
  - timeout: the run is still going and is not cancelled; call `get_findings` with the `run_id` later;
  - run no longer on the PR: says so;
  - any failure after the run started appends the `run_id` and the same `get_findings` hint.
- **Annotations:** `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: true`.

### `get_findings`

- **When:** after `run_agent_on_pr`, or when the user asks what DevDigest found on a PR.
- **Input:** `repo`, `pr_number`, optional `run_id`.
- **Output:** `reviews[]` of `{ run_id, agent_name, verdict, summary, score, findings[] }` (`run_id`, `agent_name`, `summary` are omitted when absent; `verdict` and `score` are `null`); each finding is `{ severity, title, file, lines, rationale }` with `lines` as `N` or `N-M`. Dismissed findings are dropped, order is CRITICAL, WARNING, SUGGESTION, and `rationale` is cut at 600 characters (`…` appended). Without `run_id`: the newest `review`-kind review per agent (an agent-less review is its own bucket).
- **Errors and next step:** no review yet, call `run_agent_on_pr`; unknown `run_id`: no such run on this PR; run failed or cancelled: the failure text; run done but review not stored yet, or still running: retry shortly.
- **Annotations:** read-only, `openWorldHint: false`.

### `get_conventions`

- **When:** the user needs the repo's house rules as extracted by DevDigest.
- **Input:** `repo`, `status` (`accepted` default, `pending`, `rejected`, `all`).
- **Output:** `conventions[]` of `{ rule, evidence_path, evidence_lines }` with `evidence_lines` as `start-end`, omitted when the API has none. An empty list adds a hint to run a conventions scan in the DevDigest UI.
- **Annotations:** read-only, `openWorldHint: false`.

### `get_blast_radius`

- **When:** the user asks what a PR's changes could break: which callers, endpoints and crons they reach. It reads the PR's blast radius from the DevDigest index; no LLM and no run is started.
- **Input:** `repo`, `pr_number`.
- **Output:** the body of `GET /pulls/:id/blast`, returned unchanged so it equals what the DevDigest UI shows (`outputSchema` in [`src/tool-schemas.ts`](../src/tool-schemas.ts), response schema in [`src/api.ts`](../src/api.ts)):

```ts
{
  changed_symbols: { name: string; file: string; kind: string }[];
  downstream: {
    symbol: string;
    callers: {
      name: string; file: string; line: number;
      rank?: number;
      endpoints?: string[];   // reachable from this caller's file; omitted when none
      crons?: string[];       // same, for crons
    }[];
    endpoints_affected: string[];
    crons_affected: string[];
    file?: string;            // declaring file of the symbol
    kind?: string;
    rank?: number;            // highest caller rank
    callers_truncated?: boolean;  // true when the per-symbol cap was reached
  }[];
  summary: string;            // e.g. "3 symbols · 5 callers · 2 endpoints · 1 cron"
  counts?: { symbols: number; callers: number; endpoints: number; crons: number };
  limits?: { max_callers_per_symbol: number; bfs_depth: number };
  degraded?: boolean;
  reason?: string; // known: 'flag_off' | 'index_failed' | 'index_partial' | 'repo_too_large' | 'no_data'; open so a new server reason never breaks the tool
}
```

- **Degraded results are not errors.** When the repo index is missing, partial or switched off, the tool still returns what the API has, with `degraded: true` and a `reason`. Treat the callers as best-effort then. Reasons and their meaning: [server architecture, Blast radius](../../server/docs/architecture.md#blast-radius).
- **Errors and next step:** the common ones above; plus HTTP 404 from the blast route: `PR #N of owner/name was not found by DevDigest`, open the repo in DevDigest so its PRs sync, retry.
- **Not exposed:** the prior-PR list (`GET /pulls/:id/prior-prs`) is not in `ALLOWED_ROUTES` and has no tool.
- **Annotations:** read-only, `openWorldHint: false`.

## Run behaviour (`run_agent_on_pr`)

```mermaid
sequenceDiagram
    participant C as MCP client
    participant M as devdigest MCP
    participant A as DevDigest API
    C->>M: run_agent_on_pr
    M->>A: GET /agents, /repos, /repos/:id/pulls
    M->>A: POST /pulls/:id/review { agentId }
    loop every 2.5 s
        M->>A: GET /pulls/:id/runs
        M-->>C: notifications/progress
    end
    M->>A: GET /pulls/:id/reviews
    M-->>C: verdict, score, counts
```

- **Start:** exactly one run, by `agentId` (never `all`). The API returns the run id at once; the run itself is fire-and-forget on the server.
- **Polling:** every 2.5 s the run is looked up in `GET /pulls/:id/runs`. Terminal statuses are `done`, `failed`, `cancelled`.
- **Progress:** one `notifications/progress` per poll, only when the client sent a progress token; failures to send are ignored.
- **Timeout:** `DEVDIGEST_RUN_TIMEOUT_MS`, default 600000 (10 min). On timeout the tool returns an error and does **not** cancel the run.
- **Cancel:** when the tool call is aborted by the client, the server calls `POST /runs/:id/cancel` (best-effort) and returns an error saying the run was cancelled.
- **After `done`:** the review is read from `GET /pulls/:id/reviews`, up to 3 attempts 1 s apart; if it never appears, verdict and score are `null` and `findings_count` comes from the run summary.
- **Per-request cap:** every API request times out after 30 s (`GET /repos/:id/pulls` can run a GitHub sync).

## Environment

| Variable | Default | Effect |
|----------|---------|--------|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:13001` | API base URL; loopback hosts only (`127.0.0.1`, `localhost`, `::1`), else exit 1 with the reason on stderr |
| `DEVDIGEST_RUN_TIMEOUT_MS` | `600000` | wait limit of `run_agent_on_pr` |

## Allowed API routes

Only these (`ALLOWED_ROUTES` in [`src/api.ts`](../src/api.ts)); any other path throws before a request is made:

`GET /agents` · `GET /repos` · `GET /repos/:id/pulls` · `POST /pulls/:id/review` · `GET /pulls/:id/runs` · `POST /runs/:id/cancel` · `GET /pulls/:id/reviews` · `GET /repos/:id/conventions` · `GET /pulls/:id/blast`

## Verify with the MCP Inspector

From `mcp/`, with the API running (`./scripts/dev.sh` from the repo root):

```bash
# UI
npm run inspect

# CLI: list the tools, check schema portability
npx -y @modelcontextprotocol/inspector --cli npx tsx src/index.ts --method tools/list --strict

# CLI: call a tool
npx -y @modelcontextprotocol/inspector --cli npx tsx src/index.ts --method tools/call --tool-name list_agents
```

`--strict` reports `z.string().nullable()` output fields as `type` arrays (portability warnings), so nullable strings are modelled as `.optional()` (key omitted). The exit code stays 0 unless an error-severity issue is found.

## Register in Claude Code

Project scope, from the repo root (the CLI writes `.mcp.json`; do not edit it by hand):

```bash
claude mcp add --transport stdio --scope project \
  --env DEVDIGEST_API_URL=http://127.0.0.1:13001 \
  devdigest -- mcp/node_modules/.bin/tsx mcp/src/index.ts
```

Run `npm install` in `mcp/` first so `tsx` exists.
