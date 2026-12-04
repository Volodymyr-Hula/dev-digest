import type { BlastRadius, DownstreamImpact } from "@devdigest/shared";

export type BlastCounts = NonNullable<BlastRadius["counts"]>;

/** Symbols ordered by rank (highest first), then by name; never mutates the input. */
export function sortDownstream(downstream: readonly DownstreamImpact[]): DownstreamImpact[] {
  return [...downstream].sort(
    (a, b) => (b.rank ?? 0) - (a.rank ?? 0) || a.symbol.localeCompare(b.symbol),
  );
}

/** The response's `counts`, or the same totals derived from the tree when the server omitted them. */
export function countsOf(data: BlastRadius): BlastCounts {
  if (data.counts) return data.counts;
  const endpoints = new Set<string>();
  const crons = new Set<string>();
  let callers = 0;
  for (const d of data.downstream) {
    callers += d.callers.length;
    d.endpoints_affected.forEach((e) => endpoints.add(e));
    d.crons_affected.forEach((c) => crons.add(c));
  }
  return {
    symbols: data.changed_symbols.length,
    callers,
    endpoints: endpoints.size,
    crons: crons.size,
  };
}
