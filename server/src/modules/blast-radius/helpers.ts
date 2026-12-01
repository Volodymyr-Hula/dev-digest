import type { BlastRadius, PathPulls, PrHistoryItem, PriorPrsReason } from '@devdigest/shared';
import { ConfigError } from '../../platform/errors.js';
import { BFS_DEPTH, MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js';
import type { BlastCallerRow, BlastResult } from '../repo-intel/types.js';

export interface BlastLimits {
  max_callers_per_symbol: number;
  bfs_depth: number;
}

const DEFAULT_LIMITS: BlastLimits = { max_callers_per_symbol: MAX_CALLERS_PER_SYMBOL, bfs_depth: BFS_DEPTH };

const groupKey = (file: string, symbol: string): string => `${file}\u0000${symbol}`;

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "3 symbols · 5 callers · 2 endpoints · 1 cron" — built from counts only (no LLM). */
export function buildSummary(counts: { symbols: number; callers: number; endpoints: number; crons: number }): string {
  return [
    plural(counts.symbols, 'symbol', 'symbols'),
    plural(counts.callers, 'caller', 'callers'),
    plural(counts.endpoints, 'endpoint', 'endpoints'),
    plural(counts.crons, 'cron', 'crons'),
  ].join(' · ');
}

/**
 * Flat facade result → the grouped `BlastRadius` DTO: one `downstream` entry per changed symbol
 * (keyed by declaring file + name), callers ranked, endpoints/crons from the callers' file facts.
 * Pure; `limits` defaults to the repo-intel constants.
 */
export function toBlastRadius(result: BlastResult, limits: BlastLimits = DEFAULT_LIMITS): BlastRadius {
  const byGroup = new Map<string, BlastCallerRow[]>();
  for (const c of result.callers) {
    const key = groupKey(c.viaFile, c.viaSymbol);
    const list = byGroup.get(key);
    if (list) list.push(c);
    else byGroup.set(key, [c]);
  }

  const allEndpoints = new Set<string>();
  const allCrons = new Set<string>();
  let callerTotal = 0;

  const downstream = result.changedSymbols.map((sym) => {
    const callers = [...(byGroup.get(groupKey(sym.file, sym.name)) ?? [])].sort(
      (a, b) => b.rank - a.rank || cmp(a.file, b.file) || a.line - b.line,
    );
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const c of callers) {
      const facts = result.factsByFile?.[c.file];
      for (const e of facts?.endpoints ?? []) endpoints.add(e);
      for (const k of facts?.crons ?? []) crons.add(k);
    }
    for (const e of endpoints) allEndpoints.add(e);
    for (const k of crons) allCrons.add(k);
    callerTotal += callers.length;

    return {
      symbol: sym.name,
      callers: callers.map((c) => {
        const facts = result.factsByFile?.[c.file];
        return {
          name: c.symbol,
          file: c.file,
          line: c.line,
          rank: c.rank,
          // Per-caller facts; omitted when empty to keep the payload (and MCP output) small.
          ...(facts?.endpoints.length ? { endpoints: [...facts.endpoints].sort(cmp) } : {}),
          ...(facts?.crons.length ? { crons: [...facts.crons].sort(cmp) } : {}),
        };
      }),
      endpoints_affected: [...endpoints].sort(cmp),
      crons_affected: [...crons].sort(cmp),
      file: sym.file,
      kind: sym.kind,
      rank: callers.length > 0 ? Math.max(...callers.map((c) => c.rank)) : 0,
      callers_truncated: callers.length >= limits.max_callers_per_symbol,
    };
  });

  downstream.sort(
    (a, b) => b.rank - a.rank || b.callers.length - a.callers.length || cmp(a.symbol, b.symbol) || cmp(a.file, b.file),
  );

  const counts = {
    symbols: result.changedSymbols.length,
    callers: callerTotal,
    endpoints: allEndpoints.size,
    crons: allCrons.size,
  };

  return {
    changed_symbols: result.changedSymbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
    downstream,
    summary: buildSummary(counts),
    counts,
    limits: { ...limits },
    ...(result.degraded !== undefined ? { degraded: result.degraded } : {}),
    ...(result.reason !== undefined ? { reason: result.reason } : {}),
  };
}

/**
 * Raw per-path PRs → `PrHistoryItem[]`: merged only, own PR excluded, one item per PR number
 * with the union of the paths that led to it, newest merge first, capped at `max`.
 */
export function toPriorPrs(pathPulls: PathPulls[], ownNumber: number, max: number): PrHistoryItem[] {
  const byNumber = new Map<number, PrHistoryItem>();
  for (const { path, pulls } of pathPulls) {
    for (const pr of pulls) {
      if (pr.merged_at === null || pr.number === ownNumber) continue;
      const existing = byNumber.get(pr.number);
      if (existing) {
        if (!existing.files_overlap.includes(path)) existing.files_overlap.push(path);
      } else {
        byNumber.set(pr.number, {
          pr_number: pr.number,
          title: pr.title,
          merged_at: pr.merged_at,
          author: pr.author,
          files_overlap: [path],
          notes: '',
        });
      }
    }
  }
  return [...byNumber.values()]
    .sort((a, b) => Date.parse(b.merged_at) - Date.parse(a.merged_at) || b.pr_number - a.pr_number)
    .slice(0, max);
}

/**
 * GitHub failure → degraded reason. Shape-based (like `platform/resilience.ts`): a missing token is a
 * `ConfigError`; 429, or 403 with an exhausted rate limit, is `rate_limited`; anything else `github_failed`.
 */
export function classifyGitHubError(err: unknown): PriorPrsReason {
  if (err instanceof ConfigError) return 'no_github_token';
  const e = err as { status?: number; statusCode?: number; response?: { status?: number; headers?: unknown } };
  const status = e?.status ?? e?.statusCode ?? e?.response?.status;
  if (status === 429) return 'rate_limited';
  if (status === 403) {
    const headers = e?.response?.headers as Record<string, string | number | undefined> | undefined;
    if (String(headers?.['x-ratelimit-remaining']) === '0') return 'rate_limited';
  }
  return 'github_failed';
}
