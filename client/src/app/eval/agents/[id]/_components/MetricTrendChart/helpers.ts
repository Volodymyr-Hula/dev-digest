/* Pure geometry and segmenting of the metric trend chart (no React). */
import type { EvalMetricName, EvalTrendPoint } from "@devdigest/shared";
import {
  EDGE_MARGIN,
  LABEL_CHAR_WIDTH,
  LABEL_GAP,
  LABEL_ROW_HEIGHT,
  MAX_TIME_LABELS,
  PLOT_HEIGHT,
  PLOT_LEFT,
  PLOT_RIGHT,
  TOP_PAD,
  VIEW_WIDTH,
} from "./constants";

export type TrendPointLike = Pick<
  EvalTrendPoint,
  "dataset_version" | "recall" | "precision" | "citation_accuracy"
>;

export interface Plot {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Plot box with room above it for `labelRows` rows of case-set labels. */
export function makePlot(labelRows: number): Plot {
  const top = TOP_PAD + labelRows * LABEL_ROW_HEIGHT;
  return { left: PLOT_LEFT, right: PLOT_RIGHT, top, bottom: top + PLOT_HEIGHT };
}

/** Runs oldest first (stable for equal times). */
export function sortChronological<T extends Pick<EvalTrendPoint, "ran_at">>(points: T[]): T[] {
  return points
    .map((p, i) => ({ p, i, t: Date.parse(p.ran_at) }))
    .sort((a, b) => (Number.isNaN(a.t) || Number.isNaN(b.t) ? a.i - b.i : a.t - b.t || a.i - b.i))
    .map(({ p }) => p);
}

/** x of the run at `index`; runs are spaced evenly, a single run sits in the middle. */
export function xAt(index: number, count: number, plot: Pick<Plot, "left" | "right">): number {
  if (count <= 1) return (plot.left + plot.right) / 2;
  return plot.left + (index * (plot.right - plot.left)) / (count - 1);
}

/** y of a 0..1 value; values outside the range are pinned to the edge of the plot. */
export function yAt(value: number, plot: Pick<Plot, "top" | "bottom">): number {
  const v = Math.max(0, Math.min(1, value));
  return plot.bottom - v * (plot.bottom - plot.top);
}

/**
 * Index runs of one metric that are drawn as one line. A null value is a gap, and the line is also
 * broken between two neighbouring runs of different case set versions. A run alone in its segment
 * is an isolated point (drawn as a marker only).
 */
export function buildSegments(points: TrendPointLike[], metric: EvalMetricName): number[][] {
  const segments: number[][] = [];
  let current: number[] = [];
  points.forEach((p, i) => {
    if (p[metric] == null) {
      if (current.length) segments.push(current);
      current = [];
      return;
    }
    const prev = points[i - 1];
    if (current.length && prev && prev.dataset_version !== p.dataset_version) {
      segments.push(current);
      current = [];
    }
    current.push(i);
  });
  if (current.length) segments.push(current);
  return segments;
}

/** SVG path of one segment ("M x y L x y …"); null for an isolated point. */
export function segmentPath(
  segment: number[],
  points: TrendPointLike[],
  metric: EvalMetricName,
  plot: Plot,
): string | null {
  if (segment.length < 2) return null;
  return segment
    .map((i, n) => {
      const x = xAt(i, points.length, plot);
      const y = yAt(points[i]![metric] ?? 0, plot);
      return `${n === 0 ? "M" : "L"}${round(x)} ${round(y)}`;
    })
    .join(" ");
}

/** A change of the case set between the run before `index` and the run at `index`. */
export interface CaseSetChange {
  index: number;
  from: number;
  to: number;
}

export function caseSetChanges(points: Pick<EvalTrendPoint, "dataset_version">[]): CaseSetChange[] {
  const out: CaseSetChange[] = [];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]!.dataset_version;
    const to = points[i]!.dataset_version;
    if (from !== to) out.push({ index: i, from, to });
  }
  return out;
}

export interface PlacedLabel {
  /** Left edge of the text (anchor "start"). */
  x: number;
  row: number;
  width: number;
}

export function estimateTextWidth(text: string): number {
  return text.length * LABEL_CHAR_WIDTH;
}

/** Left edge for a label centred on `center`, pushed inside `[margin, total - margin]` so it is not clipped. */
export function clampLabelX(center: number, width: number, total: number, margin = EDGE_MARGIN): number {
  const max = total - margin - width;
  if (max < margin) return margin;
  return Math.max(margin, Math.min(max, center - width / 2));
}

/**
 * Places labels centred on their break, kept inside the view and stacked in rows so that no two
 * labels of a row overlap. Input order is left to right.
 */
export function layoutLabels(items: { center: number; text: string }[], total = VIEW_WIDTH): PlacedLabel[] {
  const rowEnds: number[] = [];
  return items.map(({ center, text }) => {
    const width = estimateTextWidth(text);
    const x = clampLabelX(center, width, total);
    let row = rowEnds.findIndex((end) => end + LABEL_GAP <= x);
    if (row === -1) row = rowEnds.length;
    rowEnds[row] = x + width;
    return { x, row, width };
  });
}

/** Indices of the runs that get a time label: all of them when few, else evenly spread incl. first and last. */
export function pickTimeLabelIndices(count: number, max = MAX_TIME_LABELS): number[] {
  if (count <= 0) return [];
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const picked = new Set<number>();
  for (let n = 0; n < max; n++) picked.add(Math.round((n * (count - 1)) / (max - 1)));
  return [...picked].sort((a, b) => a - b);
}

/** Horizontal band of run `index` (half way to its neighbours): the hover and focus target. */
export function bandOf(index: number, count: number, plot: Pick<Plot, "left" | "right">): { x: number; width: number } {
  const x = xAt(index, count, plot);
  const before = index > 0 ? (xAt(index - 1, count, plot) + x) / 2 : plot.left;
  const after = index < count - 1 ? (x + xAt(index + 1, count, plot)) / 2 : plot.right;
  return { x: before, width: after - before };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
