import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalTrendPoint } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { MetricTrendChart } from "./MetricTrendChart";

/** The trend chart is hand-written SVG; the real component renders, nothing is mocked. */

function point(n: number, o: Partial<EvalTrendPoint> = {}): EvalTrendPoint {
  return {
    run_id: `run-${n}`,
    ran_at: `2026-12-${String(n).padStart(2, "0")}T10:00:00.000Z`,
    status: "completed",
    recall: 0.5,
    precision: 0.6,
    citation_accuracy: 0.7,
    model: `model-${n}`,
    agent_version: n,
    dataset_version: 1,
    cost_usd: 0.01 * n,
    trials: 1,
    ...o,
  };
}

function renderChart(trend: EvalTrendPoint[]) {
  return render(
    <IntlWrapper>
      <MetricTrendChart trend={trend} />
    </IntlWrapper>,
  );
}

const chart = () => screen.getByRole("group", { name: "Chart of recall, precision and citation accuracy per run" });
const series = (metric: string) => chart().querySelector(`[data-series="${metric}"]`)!;
const paths = (metric: string) => series(metric).querySelectorAll("path");
const markers = (metric: string) => series(metric).querySelectorAll("[data-marker]");
const bands = () => Array.from(chart().querySelectorAll<SVGElement>("[data-run-id]"));

afterEach(cleanup);

describe("MetricTrendChart", () => {
  it("AC-121/AC-120: the y axis shows exactly 0 to 1 and a value of 0.2 is drawn on the 0.2 gridline, inside the plot", () => {
    renderChart([point(1, { recall: 0.2 }), point(2, { recall: 0.2 })]);

    // Six ticks, labelled 0, 0.2, 0.4, 0.6, 0.8 and 1: the axis neither starts at 0.6 nor goes beyond 1.
    const ticks = screen.getAllByTestId("y-tick");
    expect(ticks.map((t) => t.querySelector("text")!.textContent)).toEqual(["0", "0.2", "0.4", "0.6", "0.8", "1"]);
    // The recall markers sit at the height of the "0.2" gridline, i.e. the value is not clipped or drawn as 0.
    const tick02 = ticks[1]!.querySelector("line")!.getAttribute("y1");
    const tickBottom = ticks[0]!.querySelector("line")!.getAttribute("y1");
    for (const m of Array.from(markers("recall"))) expect(m.getAttribute("cy")).toBe(tick02);
    expect(Number(tick02)).toBeLessThan(Number(tickBottom));
  });

  it("AC-120/EC-15: zero runs draw an empty state and no line, marker or focusable run", () => {
    renderChart([]);

    // With no run there is a message instead of a plot.
    expect(screen.getByText("No completed runs in this period.")).toBeInTheDocument();
    // No marker, no line, no focus target.
    expect(chart().querySelectorAll("[data-marker]")).toHaveLength(0);
    expect(chart().querySelectorAll("path")).toHaveLength(0);
    expect(bands()).toHaveLength(0);
    // The axis is still drawn.
    expect(screen.getAllByTestId("y-tick")).toHaveLength(6);
  });

  it("AC-120: one run draws one marker per metric and no line", () => {
    renderChart([point(1)]);

    // A single point cannot be a line: each of the three series has exactly one marker and no path.
    for (const m of ["recall", "precision", "citation_accuracy"]) {
      expect(markers(m)).toHaveLength(1);
      expect(paths(m)).toHaveLength(0);
    }
    // The run is reachable as one focus target and the empty message is absent.
    expect(bands()).toHaveLength(1);
    expect(screen.queryByText("No completed runs in this period.")).not.toBeInTheDocument();
  });

  it("AC-120: many runs draw one line per metric through every run, oldest to newest regardless of input order", () => {
    // 12 runs delivered newest first.
    const trend = Array.from({ length: 12 }, (_, i) => point(12 - i));
    renderChart(trend);

    // Each metric has one unbroken line and a marker per run.
    for (const m of ["recall", "precision", "citation_accuracy"]) {
      expect(paths(m)).toHaveLength(1);
      expect(markers(m)).toHaveLength(12);
    }
    // Focus targets follow chronological order, whatever the order of the input.
    expect(bands().map((b) => b.getAttribute("data-run-id"))).toEqual(
      Array.from({ length: 12 }, (_, i) => `run-${i + 1}`),
    );
    // The series are named for assistive technology with the number of runs they cover.
    expect(screen.getByRole("img", { name: "Recall of 12 runs" })).toBeInTheDocument();
  });

  it("AC-126/EC-15: a null metric leaves a gap in that metric's line only", () => {
    // Recall is missing for run 3 of 5; the other metrics have values everywhere.
    const trend = [1, 2, 3, 4, 5].map((n) => point(n, n === 3 ? { recall: null } : {}));
    renderChart(trend);

    // Recall is drawn as two lines (runs 1-2 and 4-5) with four markers: no marker or line at the gap.
    expect(paths("recall")).toHaveLength(2);
    expect(markers("recall")).toHaveLength(4);
    // Precision and citation accuracy are whole.
    expect(paths("precision")).toHaveLength(1);
    expect(markers("precision")).toHaveLength(5);
    expect(paths("citation_accuracy")).toHaveLength(1);
    expect(markers("citation_accuracy")).toHaveLength(5);
    // The gap is explained on the chart.
    expect(screen.getByText("A gap means the run has no value for this metric.")).toBeInTheDocument();
    // The run with the gap is still a focus target and its label does not claim a recall value.
    const gapBand = bands().find((b) => b.getAttribute("data-run-id") === "run-3")!;
    expect(gapBand.getAttribute("aria-label")).not.toMatch(/Recall/);
    expect(gapBand.getAttribute("aria-label")).toMatch(/Precision 60%/);
  });

  it("AC-126: a run with no value for any metric still can be focused and draws no marker", () => {
    renderChart([point(1), point(2, { recall: null, precision: null, citation_accuracy: null })]);

    // Only the first run has markers (one per metric).
    for (const m of ["recall", "precision", "citation_accuracy"]) expect(markers(m)).toHaveLength(1);
    // Both runs remain reachable.
    expect(bands()).toHaveLength(2);
  });

  it("AC-123/AC-124/EC-15: a change of dataset version breaks every line and is labelled 'Case set changed: vA → vB'", () => {
    // Runs 1-2 on case set v1, runs 3-4 on v2.
    const trend = [point(1), point(2), point(3, { dataset_version: 2 }), point(4, { dataset_version: 2 })];
    renderChart(trend);

    // One break is drawn, with both versions in its label.
    expect(screen.getAllByTestId("case-set-break")).toHaveLength(1);
    expect(screen.getByText("Case set changed: v1 → v2")).toBeInTheDocument();
    // Each metric is two separate lines, never one across the break.
    for (const m of ["recall", "precision", "citation_accuracy"]) expect(paths(m)).toHaveLength(2);
  });

  it("AC-123/AC-124: no label and no break while all runs share one dataset version", () => {
    renderChart([point(1), point(2), point(3)]);

    // Nothing to flag.
    expect(screen.queryAllByTestId("case-set-break")).toHaveLength(0);
    expect(screen.queryByText(/Case set changed/)).not.toBeInTheDocument();
  });

  it("AC-124: two breaks are labelled separately with their own versions", () => {
    renderChart([point(1), point(2, { dataset_version: 2 }), point(3, { dataset_version: 3 })]);

    // v1 → v2 and v2 → v3.
    expect(screen.getAllByTestId("case-set-break")).toHaveLength(2);
    expect(screen.getByText("Case set changed: v1 → v2")).toBeInTheDocument();
    expect(screen.getByText("Case set changed: v2 → v3")).toBeInTheDocument();
  });

  it("AC-125: a partial run is drawn with a marker different from completed runs", () => {
    renderChart([point(1), point(2, { status: "partial" }), point(3)]);

    // For each metric: two circle-type (completed) markers and one partial marker.
    for (const m of ["recall", "precision", "citation_accuracy"]) {
      const kinds = Array.from(markers(m)).map((el) => el.getAttribute("data-marker"));
      expect(kinds).toEqual(["completed", "partial", "completed"]);
    }
    // The shape differs, not just an attribute: partial is a diamond (polygon), completed a circle.
    expect(markers("recall")[0]!.tagName.toLowerCase()).toBe("circle");
    expect(markers("recall")[1]!.tagName.toLowerCase()).toBe("polygon");
    // The legend explains both markers.
    expect(screen.getByText("Partial run (some cases errored)")).toBeInTheDocument();
    expect(screen.getByText("Completed run")).toBeInTheDocument();
  });

  it("AC-122/NFR-07: a run reached by keyboard focus shows a tooltip with model, versions, cost and trials; blur hides it", async () => {
    const user = userEvent.setup();
    renderChart([
      point(1),
      point(2, { model: "claude-haiku-5.5", agent_version: 7, dataset_version: 4, cost_usd: 0.123, trials: 3, status: "partial" }),
    ]);

    // Nothing is shown until a run is pointed at or focused.
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    // Tab goes to the first run, then the second (the bands are in tab order, no mouse needed).
    await user.tab();
    expect(bands()[0]).toHaveFocus();
    expect(within(screen.getByRole("tooltip")).getByText("model-1")).toBeInTheDocument();
    await user.tab();
    expect(bands()[1]).toHaveFocus();

    // The tooltip of the focused run lists model, prompt version, dataset version, cost and trials.
    const tip = screen.getByRole("tooltip");
    const detail = (label: string) => within(tip).getByText(label).nextElementSibling!.textContent;
    expect(detail("Model")).toBe("claude-haiku-5.5");
    expect(detail("Prompt version")).toBe("v7");
    expect(detail("Dataset version")).toBe("v4");
    expect(detail("Cost")).toBe("$0.123");
    expect(detail("Trials")).toBe("3");
    // The status is given as text, not colour only.
    expect(detail("Status")).toBe("Partial");
    // The focused run references its tooltip for assistive technology.
    expect(bands()[1]!.getAttribute("aria-describedby")).toBe(tip.id);
    // Only one tooltip at a time: the first run's details are gone.
    expect(within(tip).queryByText("model-1")).not.toBeInTheDocument();

    // Escape hides the tooltip while the run stays focused.
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    // Leaving the chart also hides it (blur).
    await user.tab({ shift: true });
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    await user.tab();
    await user.tab();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("AC-122: hovering a run shows its tooltip and leaving hides it", async () => {
    const user = userEvent.setup();
    renderChart([point(1), point(2, { model: "hover-model" })]);

    // Pointing at the second run shows its details.
    await user.hover(bands()[1]!);
    expect(within(screen.getByRole("tooltip")).getByText("hover-model")).toBeInTheDocument();
    // Moving away hides the tooltip.
    await user.unhover(bands()[1]!);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("NFR-07: each run has a text label with the metric values, so the chart is readable without the tooltip", () => {
    renderChart([point(1, { recall: 0.82 })]);

    // The accessible name of the run carries recall as a percentage.
    expect(bands()[0]!.getAttribute("aria-label")).toMatch(/Recall 82%/);
  });
});
