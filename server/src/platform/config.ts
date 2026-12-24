import 'dotenv/config';
import { z } from 'zod';
import { homedir } from 'node:os';
import { join, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Central, zod-validated environment config. Loaded once at startup.
 *
 * NOTE: secret keys (OPENAI/ANTHROPIC/OPENROUTER/GITHUB_TOKEN) are deliberately
 * NOT in this schema. Feature code must access secrets through SecretsProvider,
 * never via process.env or AppConfig — the SecretsProvider is the one chokepoint
 * that reads process.env directly (see adapters/secrets/local.ts). Listing them
 * here would be dead config that never reaches AppConfig.
 */
const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default('postgres://devdigest:devdigest@localhost:55432/devdigest'),
  // Memory/RAG embeddings run on OpenAI (text-embedding-3-small, 1536-dim — the
  // pgvector columns are locked to that). Default OFF so the app makes ZERO
  // OpenAI requests; set EMBEDDINGS_ENABLED=true to turn memory retrieval on.
  EMBEDDINGS_ENABLED: z.string().optional(),
  // repo-intel facade (Tier 1). Default ON — reviews get repo skeleton +
  // callers context. Set REPO_INTEL_ENABLED=false to opt out, in which case
  // every consumer degrades to ripgrep-identical behavior (acceptance #10).
  // Note: even when on, sections only populate once the repo is indexed; an
  // unindexed repo degrades gracefully. Per-agent override: agents.repo_intel.
  REPO_INTEL_ENABLED: z.string().optional(),
  API_PORT: z.coerce.number().int().default(13001),
  // S2 (security hardening) — the API has no authentication, so it
  // binds to loopback by default. Binding anything wider (e.g. 0.0.0.0 inside
  // a container) exposes every route to the network: only do it behind your
  // own access control, and list the hostnames clients will use in
  // API_ALLOWED_HOSTS or the Host check rejects them.
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_ALLOWED_HOSTS: z.string().optional(),
  WEB_PORT: z.coerce.number().int().default(13000),
  DEVDIGEST_CLONE_DIR: z.string().optional(),
  // Export to CI: the built runner that is committed to target repositories.
  AGENT_RUNNER_DIST: z.string().optional(),
  // Project context (SPEC-01): `;`-separated repo-relative globs of Markdown
  // docs that agents and skills may attach. Unset/empty → DEFAULT_PROJECT_DOC_GLOBS.
  // `;` (not `,`) because the default glob itself contains `{a,b}` alternation.
  PROJECT_DOCS_GLOBS: z.string().optional(),
  // Global per-IP request budget per minute (`@fastify/rate-limit`, src/app.ts).
  // scripts/e2e.sh raises it: a full browser e2e run loads PR pages fast enough
  // to exceed 120/min from one IP.
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // `.env` (and .env.example) ship `LOG_LEVEL=` empty; an empty string is not a
  // valid enum member, so coerce '' → undefined to fall through to the default.
  LOG_LEVEL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),
});

export type AppConfig = {
  databaseUrl: string;
  apiPort: number;
  /** Interface the API listens on. Loopback unless API_HOST says otherwise. */
  apiHost: string;
  /**
   * Hostnames (no port, lowercase) accepted in the `Host` header — the
   * DNS-rebinding guard in `platform/local-only.ts`.
   */
  allowedHosts: string[];
  /** Browser origins allowed to call the API (CORS + Origin check). */
  allowedOrigins: string[];
  webPort: number;
  /** Global per-IP requests per minute (RATE_LIMIT_MAX, default 120). */
  rateLimitMax: number;
  /** Absolute path where repos are cloned (~/.devdigest/workspace by default). */
  cloneDir: string;
  /** Absolute path of the built `agent-runner/dist` (AGENT_RUNNER_DIST). */
  agentRunnerDist: string;
  /** Absolute path to the writable secrets store (BYO keys from the UI). */
  secretsPath: string;
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: string;
  /** Allowed CORS origin for the Next.js dev server. */
  webOrigin: string;
  /** Whether memory/RAG embeddings (OpenAI) are enabled. Default false. */
  embeddingsEnabled: boolean;
  /**
   * Whether the repo-intel facade (Tier 1: phantom-gate, callers-in-prompt) is
   * active. Default ON — set REPO_INTEL_ENABLED=false to opt out, in which case
   * every facade method returns its degraded result (`[]`) so consumers behave
   * EXACTLY like the ripgrep-only baseline.
   */
  repoIntelEnabled: boolean;
  /** Repo-relative globs of project docs that may be attached (SPEC-01, C-07). */
  projectDocGlobs: string[];
};

export const DEFAULT_PROJECT_DOC_GLOBS = ['**/{specs,docs,insights}/**/*.md'];

/**
 * Parses PROJECT_DOCS_GLOBS. A glob that is absolute or holds a `..` segment
 * could reach outside the clone, so it fails boot instead of being skipped.
 */
export function parseProjectDocGlobs(raw: string | undefined): string[] {
  const globs = (raw ?? '')
    .split(';')
    .map((g) => g.trim())
    .filter((g) => g.length > 0);
  for (const g of globs) {
    if (isAbsolute(g) || g.startsWith('/') || g.startsWith('\\') || /^[A-Za-z]:/.test(g)) {
      throw new Error(`PROJECT_DOCS_GLOBS: absolute glob not allowed: ${g}`);
    }
    if (g.split(/[\\/]/).includes('..')) {
      throw new Error(`PROJECT_DOCS_GLOBS: '..' not allowed in glob: ${g}`);
    }
  }
  return globs.length > 0 ? globs : [...DEFAULT_PROJECT_DOC_GLOBS];
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  const cloneDirRaw =
    parsed.DEVDIGEST_CLONE_DIR ?? join(homedir(), '.devdigest', 'workspace');
  const cloneDir = isAbsolute(cloneDirRaw) ? cloneDirRaw : resolve(process.cwd(), cloneDirRaw);
  return {
    databaseUrl: parsed.DATABASE_URL,
    apiPort: parsed.API_PORT,
    apiHost: parsed.API_HOST,
    allowedHosts: [
      'localhost',
      '127.0.0.1',
      '::1',
      ...(parsed.API_ALLOWED_HOSTS ?? '')
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h.length > 0),
    ],
    allowedOrigins: [`http://localhost:${parsed.WEB_PORT}`, `http://127.0.0.1:${parsed.WEB_PORT}`],
    webPort: parsed.WEB_PORT,
    rateLimitMax: parsed.RATE_LIMIT_MAX,
    cloneDir,
    // From this file, not from cwd: the API may be started from anywhere.
    agentRunnerDist: parsed.AGENT_RUNNER_DIST
      ? resolve(parsed.AGENT_RUNNER_DIST)
      : fileURLToPath(new URL('../../../agent-runner/dist', import.meta.url)),
    secretsPath: join(homedir(), '.devdigest', 'secrets.json'),
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL ?? (parsed.NODE_ENV === 'test' ? 'silent' : 'info'),
    webOrigin: `http://localhost:${parsed.WEB_PORT}`,
    embeddingsEnabled: parsed.EMBEDDINGS_ENABLED === 'true',
    repoIntelEnabled: parsed.REPO_INTEL_ENABLED !== 'false',
    projectDocGlobs: parseProjectDocGlobs(parsed.PROJECT_DOCS_GLOBS),
  };
}
