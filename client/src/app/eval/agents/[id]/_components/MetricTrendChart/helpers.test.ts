import { describe, expect, it } from "vitest";
import {
  bandOf,
  buildSegments,
  caseSetChanges,
  clampLabelX,
  layoutLabels,
  makePlot,
  pickTimeLabelIndices,
  segmentPath,
  sortChronological,
  xAt,
  yAt,
  type TrendPointLike,
} from "./helpers";

const point = (dataset_version: number, recall: number | null, precision: number | null = 0.5, citation_accuracy: number | null = 0.5): TrendPointLike => ({
  dataset_version,
  recall,
  precision,
  citation_accuracy,
});

describe("MetricTrendChart helpers", () => {
  it("AC-123/EC-15: a line is broken between neighbouring runs of different dataset versions", () => {
    // Runs 0-1 share v1, runs 2-3 share v2: two separate segments, never one line across the change.
    const points = [point(1, 0.5), point(1, 0.6), point(2, 0.7), point(2, 0.8)];
    expect(buildSegments(points, "recall")).toEqual([[0, 1], [2, 3]]);
    // The change is reported once, at the first run of the new set, with both versions for the label.
    expect(caseSetChanges(points)).toEqual([{ index: 2, from: 1, to: 2 }]);
  });

  it("AC-123: the same dataset version in all runs gives one unbroken segment and no case-set change", () => {
    const points = [point(3, 0.5), point(3, 0.6), point(3, 0.7)];
    // Nothing changed between runs, so the line stays whole.
    expect(buildSegments(points, "recall")).toEqual([[0, 1, 2]]);
    expect(caseSetChanges(points)).toEqual([]);
  });

  it("AC-123: a return to an earlier dataset version is also a change (each neighbouring pair counts)", () => {
    const points = [point(1, 0.5), point(2, 0.5), point(1, 0.5)];
    // v1 → v2 and v2 → v1 are two breaks, not zero.
    expect(caseSetChanges(points)).toEqual([
      { index: 1, from: 1, to: 2 },
      { index: 2, from: 2, to: 1 },
    ]);
    // Every run is alone in its segment.
    expect(buildSegments(points, "recall")).toEqual([[0], [1], [2]]);
  });

  it("AC-126/EC-15: a missing value is a gap that splits only that metric's line", () => {
    // Recall has no value for run 2; precision has values everywhere.
    const points = [point(1, 0.5, 0.4), point(1, 0.6, 0.5), point(1, null, 0.6), point(1, 0.8, 0.7), point(1, 0.9, 0.8)];
    // Recall is split around the gap, and the gap run belongs to no segment.
    expect(buildSegments(points, "recall")).toEqual([[0, 1], [3, 4]]);
    // Precision is untouched by recall's gap.
    expect(buildSegments(points, "precision")).toEqual([[0, 1, 2, 3, 4]]);
  });

  it("AC-126: a metric that is null in every run has no segment at all", () => {
    // Nothing to draw (and in particular nothing drawn as 0).
    expect(buildSegments([point(1, null), point(1, null)], "recall")).toEqual([]);
    expect(buildSegments([], "recall")).toEqual([]);
  });

  it("AC-120/AC-121: a run alone in its segment (0, 1 or isolated) has no line path; two or more do", () => {
    const plot = makePlot(0);
    const points = [point(1, 0.2), point(1, 0.4)];
    // A single run is an isolated point: a marker only, no line.
    expect(segmentPath([0], points, "recall", plot)).toBeNull();
    expect(segmentPath([], points, "recall", plot)).toBeNull();
    // Two runs make a "M … L …" path.
    expect(segmentPath([0, 1], points, "recall", plot)).toMatch(/^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/);
  });

  it("AC-121: the vertical axis is exactly 0..1 and 0.2 lies inside the plot", () => {
    const plot = makePlot(0);
    // 0 sits on the bottom edge, 1 on the top edge.
    expect(yAt(0, plot)).toBe(plot.bottom);
    expect(yAt(1, plot)).toBe(plot.top);
    // 0.2 is one fifth up from the bottom: inside the plot, not below the axis (the old 0.6 floor lost it).
    const y = yAt(0.2, plot);
    expect(y).toBeLessThan(plot.bottom);
    expect(y).toBeGreaterThan(plot.top);
    expect(y).toBeCloseTo(plot.bottom - 0.2 * (plot.bottom - plot.top), 6);
    // Out-of-range values are pinned to the edges rather than leaving the plot.
    expect(yAt(-0.3, plot)).toBe(plot.bottom);
    expect(yAt(1.4, plot)).toBe(plot.top);
  });

  it("AC-120: runs are spaced evenly left to right and a single run sits in the middle", () => {
    const box = { left: 100, right: 500 };
    // Three runs: first at the left edge, middle halfway, last at the right edge.
    expect(xAt(0, 3, box)).toBe(100);
    expect(xAt(1, 3, box)).toBe(300);
    expect(xAt(2, 3, box)).toBe(500);
    // One run (no division by zero): centred.
    expect(xAt(0, 1, box)).toBe(300);
    expect(Number.isFinite(xAt(0, 0, box))).toBe(true);
  });

  it("AC-120: runs are ordered oldest first regardless of the input order, ties keep input order", () => {
    const input = [
      { ran_at: "2026-12-03T10:00:00Z", id: "c" },
      { ran_at: "2026-12-01T10:00:00Z", id: "a1" },
      { ran_at: "2026-12-01T10:00:00Z", id: "a2" },
      { ran_at: "2026-12-02T10:00:00Z", id: "b" },
    ];
    // Chronological order, with the two equal timestamps in their original relative order.
    expect(sortChronological(input).map((p) => p.id)).toEqual(["a1", "a2", "b", "c"]);
    // The input array itself is not reordered.
    expect(input[0]!.id).toBe("c");
  });

  it("AC-122: each run's hover/focus band covers the run's x and the bands tile the plot without overlap", () => {
    const plot = makePlot(0);
    const bands = [0, 1, 2, 3].map((i) => bandOf(i, 4, plot));
    // The first band starts at the plot's left edge and the last one ends at its right edge.
    expect(bands[0]!.x).toBe(plot.left);
    expect(bands[3]!.x + bands[3]!.width).toBeCloseTo(plot.right, 6);
    // Each run's x is inside its own band, and neighbouring bands touch exactly.
    bands.forEach((b, i) => {
      expect(xAt(i, 4, plot)).toBeGreaterThanOrEqual(b.x);
      expect(xAt(i, 4, plot)).toBeLessThanOrEqual(b.x + b.width);
      if (i > 0) expect(b.x).toBeCloseTo(bands[i - 1]!.x + bands[i - 1]!.width, 6);
    });
    // A single run owns the whole plot.
    expect(bandOf(0, 1, plot)).toEqual({ x: plot.left, width: plot.right - plot.left });
  });

  it("AC-124: break labels stay inside the view and stack in rows instead of overlapping", () => {
    const total = 760;
    const text = "Case set changed: v1 → v2";
    // Two breaks close together and one at the far right edge.
    const placed = layoutLabels(
      [
        { center: 100, text },
        { center: 130, text },
        { center: 755, text },
      ],
      total,
    );
    // No label is clipped by either edge of the view.
    for (const p of placed) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + p.width).toBeLessThanOrEqual(total);
    }
    // The two close labels would overlap on one row, so the second goes to another row.
    expect(placed[0]!.row).toBe(0);
    expect(placed[1]!.row).toBeGreaterThan(0);
    // Labels sharing a row never overlap.
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        if (placed[i]!.row !== placed[j]!.row) continue;
        const [l, r] = placed[i]!.x <= placed[j]!.x ? [placed[i]!, placed[j]!] : [placed[j]!, placed[i]!];
        expect(l.x + l.width).toBeLessThanOrEqual(r.x);
      }
    }
    // A label centred beyond the edge is pushed back inside.
    expect(clampLabelX(2, 150, total)).toBeGreaterThanOrEqual(0);
    expect(clampLabelX(759, 150, total) + 150).toBeLessThanOrEqual(total);
  });

  it("AC-120: few runs all get a time label; many runs get a bounded set including the first and the last", () => {
    // Few runs: every run is labelled.
    expect(pickTimeLabelIndices(3)).toEqual([0, 1, 2]);
    expect(pickTimeLabelIndices(0)).toEqual([]);
    // Many runs: fewer labels than runs, increasing, and the axis ends are kept.
    const many = pickTimeLabelIndices(40);
    expect(many.length).toBeLessThan(40);
    expect(many[0]).toBe(0);
    expect(many[many.length - 1]).toBe(39);
    expect([...many].sort((a, b) => a - b)).toEqual(many);
    expect(new Set(many).size).toBe(many.length);
  });
});
