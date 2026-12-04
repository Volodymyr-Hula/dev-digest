/* Blast-radius fixtures shared by the BlastRadiusPanel, BlastTree and BlastGraph tests. */
import type { BlastCaller, BlastRadius, DownstreamImpact } from "@devdigest/shared";

export function makeCaller(over: Partial<BlastCaller> = {}): BlastCaller {
  return { name: "parseToken", file: "src/auth/session.ts", line: 42, rank: 0.5, ...over };
}

export function makeImpact(over: Partial<DownstreamImpact> = {}): DownstreamImpact {
  return {
    symbol: "verifyJwt",
    file: "src/auth/jwt.ts",
    kind: "function",
    rank: 0.5,
    callers: [makeCaller()],
    endpoints_affected: [],
    crons_affected: [],
    ...over,
  };
}

export function makeBlast(over: Partial<BlastRadius> = {}): BlastRadius {
  const downstream = over.downstream ?? [makeImpact()];
  return {
    changed_symbols: downstream.map((d) => ({ name: d.symbol, file: d.file ?? "", kind: d.kind ?? "function" })),
    downstream,
    summary: "",
    counts: { symbols: downstream.length, callers: downstream.reduce((n, d) => n + d.callers.length, 0), endpoints: 0, crons: 0 },
    limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
    ...over,
  };
}
