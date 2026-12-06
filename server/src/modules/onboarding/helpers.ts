import type {
  ChatMessage,
  OnboardingErrorCode,
  OnboardingGenerationState,
} from '@devdigest/shared';
import { ONBOARDING_LIMITS } from '@devdigest/shared';
import { wrapUntrusted } from '../../platform/prompt.js';
import type { JobRow } from '../../db/rows.js';
import {
  DATA_GUARD,
  DIAGRAM_MAX_CHARS,
  DIAGRAM_MAX_NODES,
  INTERRUPTED_ERROR,
  ONBOARDING_ERRORS,
  ONBOARDING_TIMEOUT_MS,
  PM_BUILTINS,
  QUEUED_STALE_MS,
  RUNNING_GRACE_MS,
  SETUP_PROMPT_CHAR_CAP,
  TIMEOUT_ERROR_PREFIX,
} from './constants.js';
import type {
  DroppedCounts,
  OnboardingTourDraft,
  SetupSource,
  TodoLine,
  TourSections,
} from './types.js';

/** Pure helpers for the onboarding module — path safety, grounding, clipping, job state, prompts. */

const L = ONBOARDING_LIMITS;

// ---- text and paths --------------------------------------------------------

/** Cut `text` to at most `max` characters, ending in `…` when something was cut. */
export function clip(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  if (max <= 0) return '';
  return `${t.slice(0, max - 1).trimEnd()}…`;
}

/**
 * A repo-relative path the tour may carry (AC-103): not empty, not absolute
 * (`/x`, `C:\x`, `C:/x`), no `..` segment, no NUL, no backslash.
 */
export function isSafeRepoPath(p: string): boolean {
  if (!p || p.includes('\0') || p.includes('\\')) return false;
  if (p.startsWith('/') || /^[A-Za-z]:/.test(p)) return false;
  return !p.split('/').includes('..');
}

const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ---- Mermaid ---------------------------------------------------------------

const MERMAID_SKIP_LINE = /^\s*(flowchart|graph|subgraph|end\b|classdef|class\b|style|linkstyle|click|direction|%%)/i;

/**
 * Distinct node ids of a flowchart source (heuristic: quoted labels, shape
 * brackets, edge labels and arrows are stripped, the rest are ids).
 */
export function mermaidNodeCount(src: string): number {
  const ids = new Set<string>();
  for (const raw of src.split(/\r?\n|;/)) {
    if (!raw.trim() || MERMAID_SKIP_LINE.test(raw)) continue;
    let line = raw.replace(/"[^"]*"/g, '').replace(/\|[^|]*\|/g, ' ').replace(/:::\w+/g, '');
    for (let prev = ''; prev !== line; ) {
      prev = line;
      line = line.replace(/[[({][^[\](){}]*[\])}]/g, '');
    }
    line = line
      .replace(/(?:--|==|-\.)\s+[^>\n]*?\s+(?:-->|==>|\.->|---)/g, ' ')
      .replace(/<?[-=.~]{2,}[>ox]?/g, ' ');
    for (const id of line.match(/\w+/g) ?? []) ids.add(id);
  }
  return ids.size;
}

/** The diagram when it is a flowchart of at most `DIAGRAM_MAX_NODES` nodes, else null (AC-042). */
export function groundDiagram(src: string | null): string | null {
  const d = src?.trim();
  if (!d || d.length > DIAGRAM_MAX_CHARS || d.includes('```')) return null;
  if (!/^(flowchart|graph)\b/i.test(d)) return null;
  const nodes = mermaidNodeCount(d);
  return nodes >= 1 && nodes <= DIAGRAM_MAX_NODES ? d : null;
}

// ---- run steps -------------------------------------------------------------

const SCRIPT_COMMAND = /^(npm run|pnpm run|pnpm|yarn|bun run)\s+([\w:.-]+)/;

/**
 * Package scripts a shell command invokes (`npm run <s>`, `pnpm <s>`,
 * `pnpm run <s>`, `yarn <s>`, `bun run <s>`), one per `&&` / `||` / `;` / `|`
 * segment. Package-manager built-ins (`pnpm install`) and flags are not scripts.
 */
export function scriptsOf(command: string): string[] {
  const out: string[] = [];
  for (const segment of command.split(/&&|\|\||;|\|/)) {
    const m = SCRIPT_COMMAND.exec(segment.trim());
    if (!m) continue;
    const name = m[2]!;
    const explicitRun = m[1] === 'npm run' || m[1] === 'pnpm run' || m[1] === 'bun run';
    if (name.startsWith('-')) continue;
    if (!explicitRun && PM_BUILTINS.has(name)) continue;
    out.push(name);
  }
  return out;
}

/** Keys of `scripts` in a `package.json` text; null when it does not parse to an object. */
export function packageScripts(packageJson: string | undefined): ReadonlySet<string> | null {
  if (packageJson === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(packageJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const scripts = (parsed as { scripts?: unknown }).scripts;
    if (scripts === undefined) return new Set();
    if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) return null;
    return new Set(Object.keys(scripts));
  } catch {
    return null;
  }
}

// ---- grounding -------------------------------------------------------------

export interface GroundingContext {
  /** Paths of the repo's index (`file_rank` rows) among the paths the model sent. */
  indexedPaths: ReadonlySet<string>;
  /** Setup source path → full content as read from the clone. */
  setupSources: ReadonlyMap<string, string>;
}

/** Every safe path in a draft (critical, reading, task paths), deduped — what to look up in the index. */
export function collectDraftPaths(draft: OnboardingTourDraft): string[] {
  const all = [
    ...draft.critical_paths.map((i) => i.path),
    ...draft.reading_path.map((i) => i.path),
    ...draft.first_tasks.flatMap((t) => t.paths),
  ];
  return [...new Set(all)].filter(isSafeRepoPath);
}

function groundFileItems(
  items: readonly { path: string; reason: string }[],
  max: number,
  ctx: GroundingContext,
): { path: string; reason: string }[] {
  const seen = new Set<string>();
  const out: { path: string; reason: string }[] = [];
  for (const item of items) {
    if (out.length >= max) break;
    if (!isSafeRepoPath(item.path) || !ctx.indexedPaths.has(item.path) || seen.has(item.path)) continue;
    seen.add(item.path);
    out.push({ path: item.path, reason: clip(item.reason, L.reasonMax) });
  }
  return out;
}

/** A run step survives when its source is a setup source read and its package scripts exist (AC-062/063). */
function runStepAllowed(step: { command: string; source_path: string }, ctx: GroundingContext): boolean {
  if (!step.command.trim() || !isSafeRepoPath(step.source_path)) return false;
  if (!ctx.setupSources.has(step.source_path)) return false;
  const scripts = scriptsOf(step.command);
  if (scripts.length === 0) return true;
  // A script is checked against the cited package.json; a step citing a README is checked against the root one.
  const cited = step.source_path.split('/').pop() === 'package.json' ? step.source_path : 'package.json';
  const known = packageScripts(ctx.setupSources.get(cited));
  return known !== null && scripts.every((s) => known.has(s));
}

/**
 * Turn the model's draft into a storable tour: unsafe or unindexed paths,
 * run steps without a real source or script, and tasks without a path are
 * dropped; text is clipped, lists cut to their maxima, the diagram checked.
 * `dropped` counts the items removed per section (NFR-06).
 */
export function groundTour(
  draft: OnboardingTourDraft,
  ctx: GroundingContext,
): { sections: TourSections; dropped: DroppedCounts } {
  const critical_paths = groundFileItems(draft.critical_paths, L.criticalPathsMax, ctx);
  const reading_path = groundFileItems(draft.reading_path, L.readingPathMax, ctx);

  const run_steps: TourSections['run_steps'] = [];
  for (const step of draft.run_steps) {
    if (run_steps.length >= L.runStepsMax) break;
    if (runStepAllowed(step, ctx)) {
      run_steps.push({ command: step.command.trim(), source_path: step.source_path });
    }
  }

  const first_tasks: TourSections['first_tasks'] = [];
  for (const task of draft.first_tasks) {
    if (first_tasks.length >= L.firstTasksMax) break;
    const title = clip(task.title, L.titleMax);
    const paths = [...new Set(task.paths)]
      .filter((p) => isSafeRepoPath(p) && ctx.indexedPaths.has(p))
      .slice(0, L.taskPathsMax);
    if (!title || paths.length === 0) continue;
    first_tasks.push({ title, why: clip(task.why, L.reasonMax), paths });
  }

  const diagram = groundDiagram(draft.architecture.diagram);
  const sections: TourSections = {
    architecture: { summary: clip(draft.architecture.summary, L.summaryMax), diagram },
    critical_paths,
    run_steps,
    reading_path,
    first_tasks,
  };
  const dropped: DroppedCounts = {
    critical_paths: draft.critical_paths.length - critical_paths.length,
    run_steps: draft.run_steps.length - run_steps.length,
    reading_path: draft.reading_path.length - reading_path.length,
    first_tasks: draft.first_tasks.length - first_tasks.length,
    diagram: draft.architecture.diagram?.trim() && !diagram ? 1 : 0,
  };
  return { sections, dropped };
}

/** True when all five sections are empty after grounding (AC-034). */
export function isEmptyTour(sections: TourSections): boolean {
  return (
    !sections.architecture.summary.trim() &&
    !sections.architecture.diagram &&
    sections.critical_paths.length === 0 &&
    sections.run_steps.length === 0 &&
    sections.reading_path.length === 0 &&
    sections.first_tasks.length === 0
  );
}

// ---- job state -------------------------------------------------------------

/**
 * A `queued`/`running` job row no worker will ever finish — `jobs` rows are not
 * reaped on boot, so an API restart leaves them behind. Same thresholds as the
 * conventions scan (AC-033).
 */
export function isStaleJob(job: Pick<JobRow, 'status' | 'scheduledAt' | 'startedAt'>, now: Date): boolean {
  const age = (d: Date) => now.getTime() - d.getTime();
  if (job.status === 'running') {
    return age(job.startedAt ?? job.scheduledAt) > ONBOARDING_TIMEOUT_MS + RUNNING_GRACE_MS;
  }
  if (job.status === 'queued') return age(job.scheduledAt) > QUEUED_STALE_MS;
  return false;
}

export function isActiveJob(job: JobRow | undefined, now: Date): boolean {
  return !!job && (job.status === 'queued' || job.status === 'running') && !isStaleJob(job, now);
}

/** Map a stored `jobs.error` to a stable code (messages from `ONBOARDING_ERRORS` / `TimeoutError`). */
export function generationErrorCode(error: string | null): OnboardingErrorCode {
  if (!error) return 'unknown';
  if (error === INTERRUPTED_ERROR) return 'interrupted';
  if (error.startsWith(TIMEOUT_ERROR_PREFIX)) return 'timeout';
  for (const [code, message] of Object.entries(ONBOARDING_ERRORS)) {
    if (error.startsWith(message)) return code as OnboardingErrorCode;
  }
  return 'unknown';
}

export function toGenerationState(job: JobRow | undefined, now: Date): OnboardingGenerationState | null {
  if (!job) return null;
  const stale = isStaleJob(job, now);
  const status = stale ? 'failed' : job.status === 'done' ? 'succeeded' : job.status;
  const error = stale ? INTERRUPTED_ERROR : job.error;
  return {
    status,
    error,
    error_code: status === 'failed' ? generationErrorCode(error) : null,
    started_at: job.startedAt?.toISOString() ?? null,
    finished_at: job.finishedAt?.toISOString() ?? null,
  };
}

// ---- prompt ----------------------------------------------------------------

/** A doc chosen for the prompt: all of it, or (`limit` set) its first `limit` tokens. */
export interface DocSlot {
  path: string;
  tokens: number;
  limit: number | null;
}

/**
 * Pick docs in path order while the running token sum fits `budget`; the first
 * doc that does not fit is cut to what is left and the loop stops (AC-104).
 */
export function budgetDocs(docs: readonly { path: string; tokens: number }[], budget: number): DocSlot[] {
  const out: DocSlot[] = [];
  let remaining = budget;
  for (const doc of [...docs].sort((a, b) => byPath(a.path, b.path))) {
    if (remaining <= 0) break;
    if (doc.tokens <= remaining) {
      out.push({ path: doc.path, tokens: doc.tokens, limit: null });
      remaining -= doc.tokens;
      continue;
    }
    out.push({ path: doc.path, tokens: doc.tokens, limit: remaining });
    break;
  }
  return out;
}

export interface OnboardingPromptInput {
  /** The rendered system template (no `{{…}}` left); the data guard is appended here. */
  system: string;
  /** Setup files that are NOT also sent as docs; contents are capped here. */
  setupSources: readonly SetupSource[];
  /** Every setup source path read — the only valid `source_path` values. */
  setupPaths: readonly string[];
  docs: readonly { path: string; content: string }[];
  candidates: {
    topFiles: readonly string[];
    chains: readonly (readonly string[])[];
    lowRank: readonly string[];
    todos: readonly TodoLine[];
  };
}

/** `wrapUntrusted` puts the label in an attribute — keep it quote-free. */
const label = (s: string) => s.replace(/["<>\n]/g, '_');

const list = (title: string, lines: readonly string[]) =>
  `${title}\n${lines.length > 0 ? lines.map((l) => `- ${l}`).join('\n') : '(none)'}`;

/** System + user messages for the one generation call; all repo text sits in untrusted blocks (AC-100). */
export function buildOnboardingMessages(input: OnboardingPromptInput): ChatMessage[] {
  const { candidates } = input;
  const setupBlocks = input.setupSources.map((s) =>
    wrapUntrusted(
      `setup:${label(s.path)}`,
      s.content ? s.content.slice(0, SETUP_PROMPT_CHAR_CAP) : '(content not included)',
    ),
  );
  const docBlocks = input.docs.map((d) => wrapUntrusted(`doc:${label(d.path)}`, d.content));
  const candidateBlock = wrapUntrusted(
    'candidates',
    [
      list('Top files by rank (most central first):', candidates.topFiles),
      list('Critical import chains:', candidates.chains.map((c) => c.join(' → '))),
      list('Low-rank files (first-task candidates):', candidates.lowRank),
      list(
        'TODO/FIXME lines (first-task candidates):',
        candidates.todos.map((t) => `${t.path}:${t.line}: ${t.text}`),
      ),
    ].join('\n\n'),
  );
  const sourcesBlock = wrapUntrusted('setup-source-paths', input.setupPaths.join('\n') || '(none)');
  const sections = [
    'Setup files (use as run-step sources):',
    ...setupBlocks,
    'Documentation:',
    ...docBlocks,
    'Valid `source_path` values for run_steps:',
    sourcesBlock,
    'Candidates:',
    candidateBlock,
  ];
  return [
    { role: 'system', content: `${input.system}\n\n${DATA_GUARD}` },
    { role: 'user', content: sections.join('\n\n') },
  ];
}
