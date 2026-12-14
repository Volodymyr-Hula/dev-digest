import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { IntlWrapper, testMessages } from "@/test/intl";
import { evalRunRecord } from "@/test/evals";
import { EvalMetricCards } from "./EvalMetricCards";

const m = testMessages.eval;

afterEach(cleanup);

function renderCards(props: React.ComponentProps<typeof EvalMetricCards>) {
  render(
    <IntlWrapper>
      <EvalMetricCards {...props} />
    </IntlWrapper>,
  );
  return screen.getByRole("region", { name: m.metricCards.ariaLabel });
}

/** The text of the card with this label (label span + value span + optional delta). */
function card(region: HTMLElement, label: string): HTMLElement {
  return within(region).getByText(label).parentElement as HTMLElement;
}

describe("EvalMetricCards", () => {
  it("AC-078: shows recall, precision, citation accuracy, invalid citations, unlabelled and passed/total cases of the run", () => {
    const region = renderCards({
      run: evalRunRecord({
        recall: 0.8,
        precision: 0.9,
        citation_accuracy: 1,
        invalid_citations: 2,
        unlabelled: 5,
        cases_passed: 3,
        cases_total: 4,
      }),
    });

    // Each label is paired with its value in the same card.
    expect(card(region, m.common.metrics.recall)).toHaveTextContent("80%");
    expect(card(region, m.common.metrics.precision)).toHaveTextContent("90%");
    expect(card(region, m.common.metrics.citation_accuracy)).toHaveTextContent("100%");
    expect(card(region, m.metricCards.invalidCitations)).toHaveTextContent("2");
    expect(card(region, m.metricCards.unlabelled)).toHaveTextContent("5");
    expect(card(region, m.metricCards.casesPassed)).toHaveTextContent("3/4");
  });

  it("AC-077: a metric with no value renders an em dash, while a real 0 renders 0%", () => {
    const region = renderCards({ run: evalRunRecord({ recall: null, precision: 0, citation_accuracy: null }) });

    // null → "—" (EC-11: only must_not_flag cases leaves recall without a value).
    expect(card(region, m.common.metrics.recall)).toHaveTextContent("—");
    expect(card(region, m.common.metrics.citation_accuracy)).toHaveTextContent("—");
    // 0 is a result, not a missing value.
    expect(card(region, m.common.metrics.precision)).toHaveTextContent("0%");
    expect(card(region, m.common.metrics.precision)).not.toHaveTextContent("—");
  });

  it("AC-077: with no run at all every card shows an em dash and the caption says there is no completed run", () => {
    const region = renderCards({ run: null });

    // Caption.
    expect(within(region).getByText(m.metricCards.noRun)).toBeInTheDocument();
    // Six cards, all without a value.
    for (const label of [
      m.common.metrics.recall,
      m.common.metrics.precision,
      m.common.metrics.citation_accuracy,
      m.metricCards.invalidCitations,
      m.metricCards.unlabelled,
      m.metricCards.casesPassed,
    ]) {
      expect(card(region, label)).toHaveTextContent("—");
    }
  });

  it("NFR-07: a delta is shown as signed text (+/−, pt) so direction does not depend on colour", () => {
    const region = renderCards({
      run: evalRunRecord(),
      deltas: { recall: 4, precision: -2.5, citation_accuracy: 0 },
    });

    // Up: "+4 pt"; down: "−2.5 pt" (true minus); flat: "0 pt".
    expect(card(region, m.common.metrics.recall)).toHaveTextContent("+4 pt");
    expect(card(region, m.common.metrics.precision)).toHaveTextContent("−2.5 pt");
    expect(card(region, m.common.metrics.citation_accuracy)).toHaveTextContent("0 pt");
    // The delta explains what it is compared with (tooltip text, available by title).
    expect(within(region).getByTitle("+4 pt vs previous run")).toBeInTheDocument();
  });

  it("AC-128: with no deltas (no earlier run of the same dataset version) no card shows one", () => {
    const withNull = renderCards({ run: evalRunRecord(), deltas: null });

    // No "pt" text anywhere.
    expect(withNull.textContent).not.toMatch(/pt\b/);
    cleanup();

    // A delta missing for one metric hides only that one.
    const partial = renderCards({
      run: evalRunRecord(),
      deltas: { recall: 3, precision: null, citation_accuracy: null },
    });
    expect(card(partial, m.common.metrics.recall)).toHaveTextContent("+3 pt");
    expect(card(partial, m.common.metrics.precision)).not.toHaveTextContent("pt");
  });

  it("EC-13: a partial run says how many cases errored and were not scored; a completed run has no such note", () => {
    const partial = renderCards({ run: evalRunRecord({ status: "partial", cases_errored: 2 }) });

    // Plural note with the count.
    expect(within(partial).getByText("Partial run: 2 cases errored and not scored.")).toBeInTheDocument();
    cleanup();

    const done = renderCards({ run: evalRunRecord({ status: "completed" }) });
    expect(within(done).queryByText(/Partial run/)).toBeNull();
  });
});
