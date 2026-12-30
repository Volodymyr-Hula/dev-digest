import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MultiAgentRun } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { makeColumn, makeRun } from "@/test/multi-agent";
import { RunHeader } from "./RunHeader";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderHeader(run: MultiAgentRun, view: "columns" | "tabs" = "columns") {
  const onViewChange = vi.fn();
  render(
    <IntlWrapper>
      <RunHeader run={run} repoId="repo-1" view={view} onViewChange={onViewChange} />
    </IntlWrapper>,
  );
  return { onViewChange, header: screen.getByRole("banner") };
}

const THREE = [makeColumn({ run_id: "a" }), makeColumn({ run_id: "b" }), makeColumn({ run_id: "c" })];

describe("RunHeader", () => {
  it("shows the PR, agent count, wall-clock duration and cost, and switches the view", async () => {
    const user = userEvent.setup();
    const { onViewChange, header } = renderHeader(
      makeRun({ columns: THREE, total_duration_ms: 9400, total_cost_usd: 0.18 }),
    );

    // The PR is identified by number and title (AC-046).
    expect(within(header).getByText("#482")).toBeInTheDocument();
    expect(within(header).getByText("Add rate limiting")).toBeInTheDocument();
    // Agent count, wall-clock duration and cost sum of the run (AC-046), said to be "parallel".
    expect(within(header).getByText("3 agents · parallel · 9.4s total · $0.180")).toBeInTheDocument();
    // The design's "fan-out via worktrees" wording is not used (NFR-05).
    expect(header).not.toHaveTextContent(/fan-out|worktree/i);
    // "Configure run" keeps the PR selected (AC-024).
    expect(within(header).getByRole("link", { name: "Configure run" })).toHaveAttribute(
      "href",
      "/repos/repo-1/multi-agent?pr=482",
    );

    const views = within(within(header).getByRole("group", { name: "View" }));
    // The current view is announced as pressed (AC-049).
    expect(views.getByRole("button", { name: "Columns" })).toHaveAttribute("aria-pressed", "true");
    expect(views.getByRole("button", { name: "Tabs" })).toHaveAttribute("aria-pressed", "false");

    await user.click(views.getByRole("button", { name: "Tabs" }));
    // Choosing the other view reports it to the page (AC-049).
    expect(onViewChange.mock.calls).toEqual([["tabs"]]);
  });

  it("shows dashes for an unknown duration and cost and marks Tabs as current", () => {
    const { header } = renderHeader(
      makeRun({
        columns: [makeColumn({ run_id: "a", status: "running" })],
        total_duration_ms: null,
        total_cost_usd: null,
      }),
      "tabs",
    );

    // Nothing is known yet: dashes, not zeros (AC-046, EC-09); one agent is singular.
    expect(within(header).getByText("1 agent · parallel · — total · —")).toBeInTheDocument();
    // The URL's view is the pressed one (AC-049).
    expect(within(header).getByRole("button", { name: "Tabs" })).toHaveAttribute("aria-pressed", "true");
  });
});
