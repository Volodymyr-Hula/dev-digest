/* Pure layout for the blast-radius graph: three columns, changed symbol →
   caller → endpoint/cron. No React, no DOM; positions come from column/row
   index and fixed node sizes, so the result is deterministic.

   Edge attribution: callers may carry their own `endpoints`/`crons` (per-caller
   facts). When at least one caller of a symbol carries them, a caller → endpoint/cron
   edge is drawn only from the callers that carry that label. Legacy fallback (no
   caller of the symbol has the fields): every endpoint/cron of the symbol is
   attached to EVERY caller of that symbol. A symbol without callers links its
   endpoints/crons directly (symbol → endpoint/cron) so they are never orphaned;
   so does a label of the symbol that no caller carries (never orphaned).

   Dedup: symbols by file+name; callers per column by name+file (the first
   line seen wins for the link); endpoints and crons by label, shared across
   symbols; edges by source+target pair. */
import type { DownstreamImpact } from "@devdigest/shared";

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** 0 = changed symbol, 1 = caller, 2 = endpoint / cron. */
  column: 0 | 1 | 2;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Truncated to fit the node (ends with "…" when cut). */
  label: string;
  /** Untruncated text, shown in the node's `<title>`. */
  fullLabel: string;
  /** Callers only: where the call sits, for the GitHub link. */
  file?: string;
  line?: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  /** SVG path: `M x y C …` (cubic bezier, horizontal tangents). */
  d: string;
}

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Natural size, used as the SVG viewBox. */
  width: number;
  height: number;
}

export interface LayoutOptions {
  nodeWidth: number;
  nodeHeight: number;
  columnGap: number;
  rowGap: number;
  padding: number;
  /** Approximate monospace glyph width, to size label truncation. */
  charWidth: number;
  /** Horizontal text inset inside a node. */
  textInset: number;
}

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = {
  nodeWidth: 190,
  nodeHeight: 30,
  columnGap: 70,
  rowGap: 10,
  padding: 8,
  charWidth: 7.2,
  textInset: 10,
};

const ELLIPSIS = "…";

/** `text` cut to at most `maxChars` characters, ending with "…" when shortened. */
export function truncateLabel(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  if (maxChars === 1) return ELLIPSIS;
  return text.slice(0, maxChars - 1) + ELLIPSIS;
}

/** Cubic bezier from the right edge of one node to the left edge of the next column. */
export function edgePath(x1: number, y1: number, x2: number, y2: number): string {
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

/** Whether the layout holds at least one caller node (otherwise there is nothing to graph). */
export function hasCallerNodes(layout: GraphLayout): boolean {
  return layout.nodes.some((n) => n.kind === "caller");
}

/** Lay out `downstream` (already ordered by the caller; order is kept) in three columns. */
export function layoutGraph(
  downstream: readonly DownstreamImpact[],
  opts: Partial<LayoutOptions> = {},
): GraphLayout {
  const o: LayoutOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...opts };
  const maxChars = Math.floor((o.nodeWidth - 2 * o.textInset) / o.charWidth);

  type Draft = Omit<GraphNode, "row" | "x" | "y" | "width" | "height" | "label">;
  const columns: [Draft[], Draft[], Draft[]] = [[], [], []];
  const byId = new Map<string, Draft>();
  const pairs: Array<[string, string]> = [];
  const seenPairs = new Set<string>();

  const addNode = (node: Draft): string => {
    if (!byId.has(node.id)) {
      byId.set(node.id, node);
      columns[node.column].push(node);
    }
    return node.id;
  };
  const link = (from: string, to: string) => {
    const key = `${from}\u0000${to}`;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    pairs.push([from, to]);
  };

  for (const item of downstream) {
    const symbolId = addNode({
      id: `symbol:${item.file ?? ""}|${item.symbol}`,
      kind: "symbol",
      column: 0,
      fullLabel: item.symbol,
    });

    const callerIds: string[] = [];
    // Per-caller facts (a caller id repeated in the list unions its facts).
    const factsByCaller = new Map<string, { endpoints: Set<string>; crons: Set<string> }>();
    for (const c of item.callers) {
      const id = addNode({
        id: `caller:${c.file}|${c.name}`,
        kind: "caller",
        column: 1,
        fullLabel: c.name,
        file: c.file,
        line: c.line,
      });
      link(symbolId, id);
      callerIds.push(id);
      const facts = factsByCaller.get(id) ?? { endpoints: new Set<string>(), crons: new Set<string>() };
      for (const e of c.endpoints ?? []) facts.endpoints.add(e);
      for (const k of c.crons ?? []) facts.crons.add(k);
      factsByCaller.set(id, facts);
    }
    // Legacy response: no caller of this symbol carries the fields.
    const perCaller = item.callers.some((c) => c.endpoints !== undefined || c.crons !== undefined);

    const linkTarget = (target: string, carries: (f: { endpoints: Set<string>; crons: Set<string> }) => boolean) => {
      if (callerIds.length === 0) return link(symbolId, target);
      if (!perCaller) return callerIds.forEach((callerId) => link(callerId, target));
      const owners = callerIds.filter((callerId) => carries(factsByCaller.get(callerId)!));
      // A symbol-level label no caller carries still must not be orphaned.
      if (owners.length === 0) return link(symbolId, target);
      owners.forEach((callerId) => link(callerId, target));
    };
    for (const label of item.endpoints_affected) {
      const target = addNode({ id: `endpoint:${label}`, kind: "endpoint", column: 2, fullLabel: label });
      linkTarget(target, (f) => f.endpoints.has(label));
    }
    for (const label of item.crons_affected) {
      const target = addNode({ id: `cron:${label}`, kind: "cron", column: 2, fullLabel: label });
      linkTarget(target, (f) => f.crons.has(label));
    }
  }

  const nodes: GraphNode[] = [];
  columns.forEach((col, colIndex) => {
    col.forEach((draft, row) => {
      nodes.push({
        ...draft,
        row,
        x: o.padding + colIndex * (o.nodeWidth + o.columnGap),
        y: o.padding + row * (o.nodeHeight + o.rowGap),
        width: o.nodeWidth,
        height: o.nodeHeight,
        label: truncateLabel(draft.fullLabel, maxChars),
      });
    });
  });
  const placed = new Map(nodes.map((n) => [n.id, n]));

  const edges: GraphEdge[] = [];
  for (const [from, to] of pairs) {
    const a = placed.get(from);
    const b = placed.get(to);
    if (!a || !b) continue;
    // A symbol → endpoint edge skips the caller column; it still ends at the target's left edge.
    edges.push({
      id: `${from}->${to}`,
      from,
      to,
      d: edgePath(a.x + a.width, a.y + a.height / 2, b.x, b.y + b.height / 2),
    });
  }

  const rows = Math.max(1, ...columns.map((c) => c.length));
  return {
    nodes,
    edges,
    width: 2 * o.padding + 3 * o.nodeWidth + 2 * o.columnGap,
    height: 2 * o.padding + rows * o.nodeHeight + (rows - 1) * o.rowGap,
  };
}
