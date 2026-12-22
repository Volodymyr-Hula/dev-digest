/* helpers — pure logic of the project-docs picker and the token estimate shown
   next to it. The estimate mirrors the server's run-time rules (SPEC-01 AC-060,
   AC-068, AC-069): own paths first, then inherited ones, first occurrence wins,
   a doc over the per-doc cap counts as the cap, a doc that would push the total
   over the budget is skipped and the next one is still tried. */
import type { InheritedDoc, ProjectDoc, ProjectDocList, ProjectDocType } from "@devdigest/shared";
import { PROJECT_CONTEXT_LIMITS, SERIALIZED_HEADING } from "./constants";

export interface DocRowData {
  path: string;
  /** null when the doc is not in the list (missing or list unavailable). */
  type: ProjectDocType | null;
  tokens: number | null;
  attached: boolean;
  /** Attached, but not among the active repo's documents. */
  missing: boolean;
}

export type PickerView = "loading" | "error" | "noRepo" | "notCloned" | "noDocs" | "list";

const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Attached rows first in attachment order, then the rest sorted by path (AC-021).
 *  `listKnown` false (no repo / not cloned) means absence says nothing, so no row is "missing". */
export function orderRows(docs: ProjectDoc[], attached: string[], listKnown = true): DocRowData[] {
  const found = new Map(docs.map((d) => [d.path, d]));
  const attachedSet = new Set(attached);
  const head = [...attachedSet].map((path): DocRowData => {
    const d = found.get(path);
    return { path, type: d?.type ?? null, tokens: d?.tokens ?? null, attached: true, missing: listKnown && !d };
  });
  const tail = docs
    .filter((d) => !attachedSet.has(d.path))
    .sort(byPath)
    .map((d): DocRowData => ({ path: d.path, type: d.type, tokens: d.tokens, attached: false, missing: false }));
  return [...head, ...tail];
}

/** Case-insensitive substring filter on the path (AC-022). */
export function filterRows<T extends { path: string }>(rows: T[], query: string): T[] {
  if (!query) return rows;
  const q = query.toLowerCase();
  return rows.filter((r) => r.path.toLowerCase().includes(q));
}

/** Which body the picker shows. */
export function pickerView(input: {
  repoId: string | null;
  reposLoading: boolean;
  isLoading: boolean;
  isError: boolean;
  list: ProjectDocList | undefined;
}): PickerView {
  const { repoId, reposLoading, isLoading, isError, list } = input;
  if (!repoId) return reposLoading ? "loading" : "noRepo";
  if (isLoading) return "loading";
  if (isError || !list) return "error";
  if (list.reason === "not_cloned") return "notCloned";
  return list.docs.length === 0 ? "noDocs" : "list";
}

export interface InjectionEstimate {
  /** ≈ tokens the next run would inject. */
  total: number;
  /** Injected, but cut to the per-doc cap. */
  truncated: string[];
  /** Not injected: would push the total over the budget. */
  skipped: string[];
}

/** Estimate what the next run injects (AC-029, AC-030). `inherited` is in server order. */
export function estimateInjection(own: string[], inherited: InheritedDoc[], docs: ProjectDoc[]): InjectionEstimate {
  const tokensOf = new Map(docs.map((d) => [d.path, d.tokens]));
  const requested = [...new Set([...own, ...inherited.map((i) => i.path)])];
  const truncated: string[] = [];
  const skipped: string[] = [];
  let total = 0;
  for (const path of requested) {
    const full = tokensOf.get(path);
    if (full === undefined) continue; // missing: nothing is injected
    const tokens = Math.min(full, PROJECT_CONTEXT_LIMITS.perDocTokens);
    if (total + tokens > PROJECT_CONTEXT_LIMITS.totalTokens) {
      skipped.push(path);
      continue;
    }
    total += tokens;
    if (full > PROJECT_CONTEXT_LIMITS.perDocTokens) truncated.push(path);
  }
  return { total, truncated, skipped };
}

/** Cut a long path in the middle, keeping its start and its file name (EC-13). */
export function middleTruncate(path: string, max: number): string {
  if (path.length <= max) return path;
  const keep = Math.max(max - 1, 1);
  const tail = Math.floor(keep / 2);
  const head = keep - tail;
  return `${path.slice(0, head)}…${tail > 0 ? path.slice(-tail) : ""}`;
}

/** What a skill's attached paths look like in the prompt (AC-054). */
export function serializesAs(paths: string[]): string {
  return [SERIALIZED_HEADING, ...paths.map((p) => `- ${p}`)].join("\n");
}

/** Attach (append) or detach one path. */
export function togglePath(paths: string[], path: string, on: boolean): string[] {
  if (on) return paths.includes(path) ? paths : [...paths, path];
  return paths.filter((p) => p !== path);
}

/** Move `from` to where `to` is now. Returns the same array when nothing changes. */
export function movePath(paths: string[], from: string, to: string): string[] {
  const i = paths.indexOf(from);
  const j = paths.indexOf(to);
  if (i < 0 || j < 0 || i === j) return paths;
  const next = paths.filter((p) => p !== from);
  next.splice(j, 0, from);
  return next;
}

/** Move one path by `delta` positions (±1). Returns the same array at the ends. */
export function shiftPath(paths: string[], path: string, delta: number): string[] {
  const i = paths.indexOf(path);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= paths.length) return paths;
  return movePath(paths, path, paths[j]!);
}
