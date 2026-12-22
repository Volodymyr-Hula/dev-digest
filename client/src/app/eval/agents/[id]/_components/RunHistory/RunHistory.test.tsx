import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalRunRecord } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { evalRunRecord } from "@/test/evals";
import { RunHistory } from "./RunHistory";

/** Run history table of the agent dashboard: props in, rendered rows and callbacks out. No I/O. */

type Props = Partial<React.ComponentProps<typeof RunHistory>>;

function renderHistory(runs: EvalRunRecord[], props: Props = {}) {
  const handlers = { onToggle: vi.fn(), onCompare: vi.fn(), onOpen: vi.fn() };
  const view = (p: Props) => (
    <IntlWrapper>
      <RunHistory runs={runs} selected={[]} {...handlers} {...p} />
    </IntlWrapper>
  );
  const utils = render(view(props));
  return { ...handlers, rerenderWith: (p: Props) => utils.rerender(view(p)) };
}

const compareButton = () => screen.getByRole("button", { name: "Compare" });
/** Body rows, in table order (the header row is skipped). */
const bodyRows = () => screen.getAllByRole("row").slice(1);
const cellsOf = (row: HTMLElement) => within(row).getAllByRole("cell");

afterEach(cleanup);

describe("RunHistory", () => {
  it("AC-090/AC-092: a row shows model, versions, trials, the three metrics, passed/total, cost and status as text; an unknown cost or metric is an em dash", () => {
    renderHistory([
      evalRunRecord({
        id: "run-b",
        status: "partial",
        model: "claude-haiku-5.5",
        agent_version: 7,
        dataset_version: 3,
        trials: 3,
        recall: 0.82,
        precision: null,
        citation_accuracy: 1,
        cases_passed: 5,
        cases_total: 6,
        cost_usd: null,
      }),
      evalRunRecord({ id: "run-a", cost_usd: 0.123, model: "claude-sonnet-4", agent_version: 6 }),
    ]);

    // The table has a column header for each of the shown fields.
    for (const name of ["Started", "Status", "Model", "Prompt", "Dataset", "Trials", "Recall", "Precision", "Citation", "Cases", "Cost"]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
    // Rows come in the order they were given (the server sends newest first).
    const rows = bodyRows();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.getAttribute("data-run-id"))).toEqual(["run-b", "run-a"]);

    // First run: status in words, model, versions, trials, metrics, passed/total.
    const c = cellsOf(rows[0]!).map((x) => x.textContent);
    expect(c[2]).toBe("Partial");
    expect(c[3]).toBe("claude-haiku-5.5");
    expect(c[4]).toBe("v7");
    expect(c[5]).toBe("v3");
    expect(c[6]).toBe("3");
    expect(c[7]).toBe("82%");
    // AC-092 / D-13: a missing metric is a dash, not 0%.
    expect(c[8]).toBe("—");
    expect(c[9]).toBe("100%");
    expect(c[10]).toBe("5/6");
    // AC-092: a run whose price is unknown shows "—" as its cost.
    expect(c[11]).toBe("—");
    // A priced run shows its cost.
    expect(cellsOf(rows[1]!)[11]!.textContent).toBe("$0.123");
  });

  it("AC-091: only a run flagged skills_changed is marked 'skills changed'", () => {
    renderHistory([
      evalRunRecord({ id: "new", agent_version: 4, skills_changed: true }),
      evalRunRecord({ id: "old", agent_version: 4, skills_changed: false }),
    ]);

    // The newer run has the same prompt version as the older one but different skills: it is marked.
    const [newer, older] = bodyRows();
    expect(within(newer!).getByText("skills changed")).toBeInTheDocument();
    // The other row has no such mark, so the marker means something.
    expect(within(older!).queryByText("skills changed")).not.toBeInTheDocument();
  });

  it("AC-100: Compare is enabled only with exactly two comparable runs selected (0, 1, 2 and 3)", () => {
    const runs = [1, 2, 3].map((n) => evalRunRecord({ id: `run-${n}`, ran_at: `2026-12-0${n}T10:00:00.000Z` }));
    const { rerenderWith, onCompare } = renderHistory(runs, { selected: [] });

    // None selected: disabled, and the hint says what to do.
    expect(compareButton()).toBeDisabled();
    expect(screen.getByText("Select two completed or partial runs to compare them.")).toBeInTheDocument();
    // One selected: still disabled.
    rerenderWith({ selected: ["run-1"] });
    expect(compareButton()).toBeDisabled();
    // Exactly two: enabled and the hint goes away.
    rerenderWith({ selected: ["run-1", "run-3"] });
    expect(compareButton()).toBeEnabled();
    expect(screen.queryByText("Select two completed or partial runs to compare them.")).not.toBeInTheDocument();
    // Three: disabled again.
    rerenderWith({ selected: ["run-1", "run-2", "run-3"] });
    expect(compareButton()).toBeDisabled();
    // The callback is not fired by a disabled button.
    expect(onCompare).not.toHaveBeenCalled();
  });

  it("AC-100: a completed and a partial run can be selected; running, failed and cancelled runs cannot", async () => {
    const user = userEvent.setup();
    const { onToggle, onCompare, rerenderWith } = renderHistory(
      [
        evalRunRecord({ id: "r-completed", status: "completed" }),
        evalRunRecord({ id: "r-partial", status: "partial" }),
        evalRunRecord({ id: "r-running", status: "running", recall: null, precision: null, citation_accuracy: null }),
        evalRunRecord({ id: "r-failed", status: "failed" }),
        evalRunRecord({ id: "r-cancelled", status: "cancelled" }),
      ],
      { selected: [] },
    );
    const checkboxFor = (id: string) =>
      within(bodyRows().find((r) => r.getAttribute("data-run-id") === id)!).getByRole("checkbox");

    // Only runs with scores are selectable.
    expect(checkboxFor("r-completed")).toBeEnabled();
    expect(checkboxFor("r-partial")).toBeEnabled();
    expect(checkboxFor("r-running")).toBeDisabled();
    expect(checkboxFor("r-failed")).toBeDisabled();
    expect(checkboxFor("r-cancelled")).toBeDisabled();

    // Clicking a selectable run reports its id; clicking a disabled one reports nothing.
    await user.click(checkboxFor("r-partial"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith("r-partial");
    await user.click(checkboxFor("r-failed"));
    expect(onToggle).toHaveBeenCalledTimes(1);

    // Two comparable runs selected: Compare is enabled and fires.
    rerenderWith({ selected: ["r-completed", "r-partial"] });
    expect(checkboxFor("r-completed")).toBeChecked();
    expect(checkboxFor("r-running")).not.toBeChecked();
    await user.click(compareButton());
    expect(onCompare).toHaveBeenCalledTimes(1);
  });

  it("AC-093: clicking a run's start time opens that run", async () => {
    const user = userEvent.setup();
    const { onOpen } = renderHistory([evalRunRecord({ id: "run-x" }), evalRunRecord({ id: "run-y" })]);

    // The time of the second row is a button named "Open run <time>"; it opens run-y only.
    const second = bodyRows()[1]!;
    await user.click(within(second).getByRole("button", { name: /^Open run / }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("run-y");
  });

  it("AC-090: with no runs in the period the table is replaced by an empty message and Compare stays disabled", () => {
    renderHistory([]);

    // The empty state says so and offers the next step.
    expect(screen.getByText("No runs in this period.")).toBeInTheDocument();
    expect(screen.getByText("Start a run to see its metrics here.")).toBeInTheDocument();
    // No table, no selection hint (nothing to select), Compare disabled.
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("Select two completed or partial runs to compare them.")).not.toBeInTheDocument();
    expect(compareButton()).toBeDisabled();
  });
});
