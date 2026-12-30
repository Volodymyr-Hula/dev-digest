# `@devdigest/api` — the engine (Fastify + Postgres)

The DevDigest backend: imports repos and pull requests, indexes a repo with
`repo-intel`, stores agents, and runs the reviewer (diff → `reviewer-core` →
grounded structured findings). Fastify 5 + Drizzle ORM over Postgres (pgvector).
Adapters (LLM, GitHub, git, ast-grep, …) sit behind a DI container so they can be
swapped for mocks in tests.

> This is the **starter** module set. Later milestones add their own modules
> (skills, intent/smart-diff, blast, brief/context/onboarding, eval/ci/hooks,
> memory, plugins, …) — each is a self-contained `modules/<name>/` plugin plus,
> usually, a slot it starts feeding the reviewer prompt.

- **Run:** `pnpm dev`. **Migrate/seed:** `pnpm db:migrate`,
  `pnpm db:seed`. **Test:** see [`../TESTING.md`](../TESTING.md).
- **No keys required to boot:** `loadConfig` (`src/platform/config.ts`) marks
  every secret optional; keys can also be set at runtime via Settings.
- **Where keys live:** secrets are stored in `~/.devdigest/secrets.json` (mode
  `0600`, written when you enter a key in Settings) with `process.env` as a
  fallback — never in git or the database. The one read chokepoint is
  `LocalSecretsProvider` (`src/adapters/secrets/local.ts`); `GITHUB_TOKEN` is
  canonical and `GITHUB_PAT` is accepted as a fallback.

## Request & DI flow

```mermaid
flowchart LR
  REQ["HTTP request"] --> MW["plugins (registered before modules)<br/>helmet · cors · rate-limit · SSE"]
  MW --> VAL["route zod schema<br/>params/body validation"]
  VAL --> MOD["feature module plugin<br/>modules/&lt;name&gt;/routes.ts"]
  MOD --> SVC["service<br/>(e.g. ReviewService)"]
  SVC --> DI{"DI container<br/>platform/container.ts"}
  DI --> ADP["adapters (ports)<br/>llm · github · git · astgrep · tokenizer · secrets · http fetch"]
  ADP -->|"prod"| EXT["LLM (OpenAI/Anthropic) · GitHub · git · pgvector · skill URLs (https, public hosts only)"]
  ADP -->|"tests"| MOCK["src/adapters/mocks.ts<br/>MockLLMProvider · MockGitClient · …"]
  SVC --> DB[("Drizzle → Postgres")]
  SVC -. "run traces" .-> SSE["SSE stream → client"]
  VAL -. "invalid" .-> ERR["error handler (structured envelope)<br/>validation → 422 · AppError → status<br/>response serialization → 500"]
  SVC -. "throws" .-> ERR
```

Boot order, DI details and the reasons behind them: [`docs/architecture.md`](docs/architecture.md).
Status codes, rate limits and guards: [`specs/api-error-envelope.md`](specs/api-error-envelope.md).

## API map (starter)

Each module owns its routes (`modules/<name>/routes.ts`). Grouped by domain:

```mermaid
flowchart TB
  subgraph Repos_PRs["Repos & PRs"]
    repos["repos<br/>/repos"]
    pulls["pulls<br/>/pulls/:id · /pulls/:id/comments"]
    polling["polling<br/>/repos/:id/poll"]
  end
  subgraph Review["Review & runs"]
    reviews["reviews<br/>/pulls/:id/review · /reviews · /findings/:id/(accept|dismiss|learn)<br/>/runs/:id/(events|trace)"]
    multiAgent["multi-agent (reads)<br/>/multi-agent-runs/:id · /pulls/:id/multi-agent · /agents/run-estimates"]
    brief["brief<br/>GET · POST /pulls/:id/brief"]
  end
  subgraph Agents["Agents"]
    agents["agents<br/>/agents · /agents/:id · /agents/:id/skills"]
    skills["skills<br/>/skills · /skills/:id · /skills/tags · /skills/:id/versions(/:v/activate)<br/>/skills/import/preview"]
    conventions["conventions<br/>/repos/:id/conventions(/scan|/attach) · /conventions/:id"]
    projectContext["project-context<br/>/repos/:id/project-docs(/content) · /project-docs/usage · /agents/:id/context · /skills/:id/context"]
  end
  subgraph Ci["Export to CI"]
    ci["ci<br/>/agents/:id/(ci/preview|export-ci|ci-installations)<br/>/ci-runs(/sync)"]
  end
  subgraph Evals["Agent evals"]
    evals["evals<br/>/findings/:id/eval-case · /agents/:id/(eval-cases|eval-runs|eval-dashboard)<br/>/eval-cases/:id(/confirm|/run) · /eval-runs/(:id|compare|:id/cancel) · /eval-dashboard"]
  end
  subgraph Intel["Repo intelligence"]
    repoIntel["repo-intel<br/>/repos/:id/index-state · /resync"]
  end
  subgraph Platform["Platform"]
    settings["settings<br/>/settings · /providers"]
    workspace["workspace<br/>/workspace"]
  end
  HEALTH["/health (liveness) · /health/ready (DB ping → 200/503)"]
```

PR Brief (`modules/brief`): `GET /pulls/:id/brief` returns `{ brief, stale }` and never calls a model; `POST /pulls/:id/brief` (no body, 10/min) makes one structured call with the `risk_brief` feature model, stores the brief in `pr_brief` and records an `agent_runs` row with `kind='brief'` and `attempts` (migration 0018). Errors: 404 `not_found`, 500 `config_error`, 502 `external_service_error`, 504 `brief_timeout`. Details: [docs/architecture.md](docs/architecture.md#pr-brief).

Multi-agent review (`modules/multi-agent`): `POST /pulls/:id/review {agentIds: [1–20 uuids]}` starts one multi-agent run whose agents run at most 4 at a time (`modules/reviews`). `GET /multi-agent-runs/:id` returns one column per agent plus the location groups where agents agree or disagree, `GET /pulls/:id/multi-agent` the PR's latest run, `GET /agents/run-estimates` the mean duration and cost per agent. `POST /findings/:id/learn` stores a finding as a `memory` entry. The reads call no model. Details: [specs/review-flow.md](specs/review-flow.md#multi-agent-reads-modulesmulti-agent).
Export to CI (`modules/ci`): an agent, its skills, the built `agent-runner` and a generated workflow reach a target repository as a setup PR from `devdigest/ci` or as a zip. Results are pulled: `POST /ci-runs/sync` reads workflow runs and artifacts from GitHub and stores a result only when it matches GitHub's own data; no route accepts a result. Details: [specs/ci.md](specs/ci.md), user guide: [../docs/export-to-ci.md](../docs/export-to-ci.md).

Agent evals (`modules/evals`): cases are frozen diffs with one expectation (from an accepted or dismissed finding, or hand-written). `POST /agents/:id/eval-runs` `{trials: 1–5}` freezes the active cases and the agent configuration into an `eval_runs` row, answers at once and runs the executions in the background (3 at a time, one set run per agent). Scoring is code only: recall, precision, citation accuracy. A boot reaper fails runs left running. Details: [specs/agent-evals.md](specs/agent-evals.md), [docs/architecture.md](docs/architecture.md).

## Environment

`server/.env` (copied from `.env.example`):

| Var | Default | Notes |
|-----|---------|-------|
| `DATABASE_URL` | local Docker Postgres (port: [root README](../README.md)) | required to migrate/serve |
| `API_PORT` / `WEB_PORT` | dev ports ([root README](../README.md)) | API port; `WEB_PORT` also sets the allowed CORS origin |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY` | — | optional, per-provider; also settable via Settings UI |
| `GITHUB_TOKEN` | — | optional; PAT with repo scope (`GITHUB_PAT` accepted as a fallback) |
| `EMBEDDINGS_ENABLED` | `false` | memory/RAG embeddings (OpenAI); off → **zero** OpenAI calls |
| `REPO_INTEL_ENABLED` | `true` | repo skeleton + callers in the prompt; `false` → ripgrep-only |
| `PROJECT_DOCS_GLOBS` | `**/{specs,docs,insights}/**/*.md` | `;`-separated repo-relative globs of Markdown docs agents/skills may attach (project context). Supported: `**`, `*`, `?`, one level of `{a,b}`; anything else is literal. Absolute or `..` globs fail boot. Limits: 1000 listed docs, 50 attached per agent/skill, 8000 tokens per doc, 20000 per prompt (repeated per map-reduce chunk) |
| `AGENT_RUNNER_DIST` | `../agent-runner/dist` (from the source file, not cwd) | The built runner an export commits. Missing `index.js` → preview and export answer 503 `runner_not_built` |
| `DEVDIGEST_CLONE_DIR` | `./clones` | imported-repo checkouts (git-ignored) |
| `LOG_LEVEL` | `info` (`silent` in test) | pino level |
| `RATE_LIMIT_MAX` | `120` | global requests per minute per IP; `scripts/e2e.sh` raises it to 10000 (`E2E_RATE_LIMIT_MAX`) |
| `NODE_ENV` | `development` | `test` → silent logs + rate limiting disabled (per-route limits too) |

pgvector is enabled by migration `0000`. `pnpm db:seed` is idempotent demo data;
its contents are listed in [`../e2e/specs/seed-fixtures.md`](../e2e/specs/seed-fixtures.md).

## Review context

What the server feeds the engine (diff, repo-intel enrichment, task line) is
pinned in [`specs/review-flow.md`](specs/review-flow.md#2-context-assembly-reviewsrun-executorts).
Prompt assembly and the injection guard are explained in
[`../reviewer-core/docs/pipeline.md`](../reviewer-core/docs/pipeline.md), and the
grounding rules are in [`../reviewer-core/specs/grounding.md`](../reviewer-core/specs/grounding.md).
