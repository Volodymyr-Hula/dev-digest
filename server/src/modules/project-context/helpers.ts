import type {
  InheritedDoc,
  ProjectContextEntry,
  ProjectContextSource,
  ProjectDocType,
  ProjectDocUsage,
} from '@devdigest/shared';
import { PROJECT_CONTEXT_LIMITS } from '@devdigest/shared';
import {
  DEFAULT_DOC_TYPE,
  DOC_TYPE_SEGMENTS,
  EXCLUDED_SEGMENTS,
  MAX_DOC_PATH_LENGTH,
  PATH_REJECTION,
  type PathRejection,
} from './constants.js';
import type { InheritedRow, TokenCounter, UsageRow } from './types.js';

// ---- globs -----------------------------------------------------------------

const REGEX_SPECIAL = /[.+^$()|[\]\\{}]/;

function escapeChar(ch: string): string {
  return REGEX_SPECIAL.test(ch) ? `\\${ch}` : ch;
}

/**
 * Compile one glob of the supported subset: `**` (any number of segments),
 * `*` (inside a segment), `?` (one char) and one level of `{a,b}`. Anything
 * else is a literal. Matching is case-sensitive and anchored.
 */
function compileGlob(glob: string): RegExp {
  let out = '';
  let inBrace = false;
  for (let i = 0; i < glob.length; i++) {
    const ch = glob.charAt(i);
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        const atSegmentStart = i === 0 || glob[i - 1] === '/';
        if (atSegmentStart && glob[i + 2] === '/') {
          out += '(?:.*/)?'; // `**/` — zero or more directories
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if (ch === '{' && !inBrace && glob.indexOf('}', i) > i) {
      inBrace = true;
      out += '(?:';
    } else if (ch === '}' && inBrace) {
      inBrace = false;
      out += ')';
    } else if (ch === ',' && inBrace) {
      out += '|';
    } else {
      out += escapeChar(ch);
    }
  }
  return new RegExp(`^${out}$`);
}

export function compileGlobs(globs: readonly string[]): RegExp[] {
  return globs.map(compileGlob);
}

export function matchesAny(path: string, matchers: readonly RegExp[]): boolean {
  return matchers.some((m) => m.test(path));
}

export function isMarkdownPath(path: string): boolean {
  return /\.md$/i.test(path);
}

// ---- type + path validation -------------------------------------------------

/** Type from the nearest directory segment among specs/docs/insights, else `other` (AC-004, AC-005). */
export function docTypeFor(path: string): ProjectDocType {
  const dirs = path.split('/').slice(0, -1);
  for (let i = dirs.length - 1; i >= 0; i--) {
    const seg = dirs[i] as string;
    if (DOC_TYPE_SEGMENTS.has(seg)) return seg as ProjectDocType;
  }
  return DEFAULT_DOC_TYPE;
}

export type PathCheck = { ok: true } | { ok: false; reason: PathRejection };

/**
 * Structural check of a repo-relative doc path (AC-010). Pure: it never touches
 * the filesystem. Containment in the clone is a separate, later check.
 */
export function validateDocPath(path: string, matchers: readonly RegExp[]): PathCheck {
  const reject = (reason: PathRejection): PathCheck => ({ ok: false, reason });
  if (path.length === 0) return reject(PATH_REJECTION.empty);
  if (path.length > MAX_DOC_PATH_LENGTH) return reject(PATH_REJECTION.tooLong);
  if (path.includes('\0')) return reject(PATH_REJECTION.nul);
  if (path.includes('\\')) return reject(PATH_REJECTION.backslash);
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) return reject(PATH_REJECTION.absolute);
  const segments = path.split('/');
  if (segments.some((s) => s === '')) return reject(PATH_REJECTION.emptySegment);
  if (segments.includes('..')) return reject(PATH_REJECTION.parentSegment);
  if (segments.includes('.')) return reject(PATH_REJECTION.dotSegment);
  if (!isMarkdownPath(path)) return reject(PATH_REJECTION.notMarkdown);
  if (segments.some((s) => EXCLUDED_SEGMENTS.has(s))) return reject(PATH_REJECTION.excludedDir);
  if (!matchesAny(path, matchers)) return reject(PATH_REJECTION.noGlobMatch);
  return { ok: true };
}

// ---- merge -------------------------------------------------------------------

export interface RequestedDoc {
  path: string;
  /** Every owner that asked for this path (agent first, then skills). */
  sources: ProjectContextSource[];
}

/**
 * The requested document list for a run (AC-060): the agent's paths in order,
 * then each enabled linked skill's paths (skills by name, paths by position).
 * A path keeps its first position; every owner is recorded in `sources` (EC-02).
 * `inherited` must already be in prompt order — `inheritedForAgent` orders it in
 * SQL with the same `ORDER BY` as `agents/repository.ts` `linkedSkills`; a JS
 * re-sort here would diverge from it under a byte-order collation.
 */
export function mergeRequested(
  agentPaths: readonly string[],
  inherited: readonly InheritedRow[],
): RequestedDoc[] {
  const byPath = new Map<string, RequestedDoc>();
  const add = (path: string, source: ProjectContextSource) => {
    const existing = byPath.get(path);
    if (existing) existing.sources.push(source);
    else byPath.set(path, { path, sources: [source] });
  };
  for (const p of agentPaths) add(p, { kind: 'agent' });
  for (const row of inherited) {
    const existing = byPath.get(row.path);
    const dup = existing?.sources.some((s) => s.kind === 'skill' && s.id === row.skillId);
    if (!dup) add(row.path, { kind: 'skill', id: row.skillId, name: row.skillName });
  }
  return [...byPath.values()];
}

/** Group inherited rows by path, in first-seen order (C-03 `inherited`). */
export function groupInherited(rows: readonly InheritedRow[]): InheritedDoc[] {
  const byPath = new Map<string, InheritedDoc>();
  for (const r of rows) {
    const doc = byPath.get(r.path) ?? { path: r.path, skills: [] };
    if (!doc.skills.some((s) => s.id === r.skillId)) {
      doc.skills.push({ id: r.skillId, name: r.skillName });
    }
    byPath.set(r.path, doc);
  }
  return [...byPath.values()];
}

// ---- budgets -------------------------------------------------------------------

export function truncationMarker(max: number, total: number): string {
  return `[truncated: ${max} of ${total} tokens]`;
}

export type BudgetStatus = Extract<
  ProjectContextEntry['status'],
  'included' | 'truncated' | 'skipped_budget'
>;

export interface BudgetResult {
  path: string;
  status: BudgetStatus;
  /** Tokens of the injected text; 0 when skipped. */
  tokens: number;
  /** The text to inject; absent when skipped. */
  content?: string;
}

/**
 * Apply the per-document and total token budgets in order (AC-068, AC-069).
 * A document over the per-doc limit is cut with `tokenizer.head` and a marker
 * line; the budget counts the injected text. A document that would push the
 * total over the limit is skipped and the next one is still tried.
 */
export function applyBudgets(
  docs: readonly { path: string; content: string }[],
  tokenizer: TokenCounter,
  limits: { perDocTokens: number; totalTokens: number } = PROJECT_CONTEXT_LIMITS,
): { results: BudgetResult[]; totalTokens: number } {
  const results: BudgetResult[] = [];
  let total = 0;
  for (const doc of docs) {
    const full = tokenizer.count(doc.content);
    let text = doc.content;
    let tokens = full;
    let status: BudgetStatus = 'included';
    if (full > limits.perDocTokens) {
      text = `${tokenizer.head(doc.content, limits.perDocTokens)}\n${truncationMarker(limits.perDocTokens, full)}`;
      tokens = tokenizer.count(text);
      status = 'truncated';
    }
    if (total + tokens > limits.totalTokens) {
      results.push({ path: doc.path, status: 'skipped_budget', tokens: 0 });
      continue;
    }
    total += tokens;
    results.push({ path: doc.path, status, tokens, content: text });
  }
  return { results, totalTokens: total };
}

/** Live-log line for the run (AC-087). */
export function projectContextLogLine(docCount: number, tokens: number): string {
  return `Project context: ${docCount} doc(s), ≈${tokens} tokens`;
}

/** Usage rows grouped per path, sorted by path; users sorted by name, each listed once. */
export function groupUsage(rows: readonly UsageRow[]): ProjectDocUsage[] {
  const byPath = new Map<string, { agent: Map<string, string>; skill: Map<string, string> }>();
  for (const r of rows) {
    const group = byPath.get(r.path) ?? { agent: new Map(), skill: new Map() };
    group[r.kind].set(r.id, r.name);
    byPath.set(r.path, group);
  }
  const users = (m: Map<string, string>) =>
    [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  return [...byPath]
    .map(([path, g]) => ({ path, agents: users(g.agent), skills: users(g.skill) }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}
