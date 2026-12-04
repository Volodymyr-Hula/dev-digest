/**
 * repo-intel pure helpers — no I/O, no container, no DB. Unit-testable.
 * Used by the `getBlastRadius` facade (service.ts).
 */
import { TEST_FILE_PATTERNS } from './constants.js';
import type { BlastCallerRow, DegradedReason, IndexState } from './types.js';

type FactsEntry = { endpoints: string[]; crons: string[] };

/**
 * Cap callers to `max` PER (viaFile, viaSymbol) group, keeping the highest
 * rank. Returns callers ordered by rank desc (stable for equal ranks).
 */
export function capCallersPerSymbol(callers: BlastCallerRow[], max: number): BlastCallerRow[] {
  const sorted = [...callers].sort((a, b) => b.rank - a.rank);
  const perGroup = new Map<string, number>();
  const out: BlastCallerRow[] = [];
  for (const c of sorted) {
    const key = `${c.viaFile}|${c.viaSymbol}`;
    const n = perGroup.get(key) ?? 0;
    if (n >= max) continue;
    perGroup.set(key, n + 1);
    out.push(c);
  }
  return out;
}

/** True when `path` is a test file (see `TEST_FILE_PATTERNS`). Backslashes are normalised. */
export function isTestFile(path: string): boolean {
  const p = path.replace(/\\/g, '/');
  return TEST_FILE_PATTERNS.some((re) => re.test(p));
}

/** Drop callers located in the file that declares the symbol they reach. */
export function excludeDeclaringFile<T extends { file: string; viaFile: string }>(
  callers: T[],
): T[] {
  return callers.filter((c) => c.file !== c.viaFile);
}

/**
 * Reason for a blast result served by the fallback (persistent index unused).
 * `flagOn` is `config.repoIntelEnabled`; `state` is the index row or null.
 */
export function fallbackReason(flagOn: boolean, state: IndexState | null): DegradedReason {
  if (!flagOn) return 'flag_off';
  if (state && (state.status === 'degraded' || state.status === 'failed')) {
    return state.degradedReason ?? 'index_failed';
  }
  return 'no_data';
}

/**
 * One importer hop. `origins` maps a file to the caller files that reach it
 * (initially each caller file maps to itself). For every edge whose `toFile`
 * is already reached, `fromFile` becomes reached by the same origins. Mutates
 * `origins`; returns the files newly reached by at least one origin (the next
 * hop's frontier). Terminates on import cycles because an origin is added once.
 */
export function advanceImporterHop(
  origins: Map<string, Set<string>>,
  edges: Array<{ fromFile: string; toFile: string }>,
): Set<string> {
  const frontier = new Set<string>();
  for (const e of edges) {
    const src = origins.get(e.toFile);
    if (!src) continue;
    let dest = origins.get(e.fromFile);
    if (!dest) {
      dest = new Set();
      origins.set(e.fromFile, dest);
    }
    for (const o of src) {
      if (dest.has(o)) continue;
      dest.add(o);
      frontier.add(e.fromFile);
    }
  }
  return frontier;
}

/**
 * Per caller file: union of the facts of every file that reaches it (itself and
 * its importers, per `origins`). A caller gets a key only when at least one
 * contributing file has a facts row.
 */
export function unionFactsByOrigin(
  origins: Map<string, Set<string>>,
  facts: Array<{ filePath: string; endpoints: string[]; crons: string[] }>,
): Record<string, FactsEntry> {
  const acc = new Map<string, { endpoints: Set<string>; crons: Set<string> }>();
  for (const f of facts) {
    for (const o of origins.get(f.filePath) ?? []) {
      let entry = acc.get(o);
      if (!entry) {
        entry = { endpoints: new Set(), crons: new Set() };
        acc.set(o, entry);
      }
      for (const e of f.endpoints) entry.endpoints.add(e);
      for (const c of f.crons) entry.crons.add(c);
    }
  }
  const out: Record<string, FactsEntry> = {};
  for (const [file, e] of acc) out[file] = { endpoints: [...e.endpoints], crons: [...e.crons] };
  return out;
}
