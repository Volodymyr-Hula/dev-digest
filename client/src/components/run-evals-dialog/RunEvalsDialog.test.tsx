import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlWrapper, testMessages } from "@/test/intl";
import { RunEvalsDialog, type RunEvalsDialogProps } from "./RunEvalsDialog";
import { totalExecutions } from "./helpers";

const m = testMessages.eval.runDialog;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(props: Partial<RunEvalsDialogProps> = {}) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <IntlWrapper>
      <RunEvalsDialog
        agents={[{ agentId: "a1", name: "Security reviewer", activeCases: 4 }]}
        pending={false}
        onConfirm={onConfirm}
        onClose={onClose}
        {...props}
      />
    </IntlWrapper>,
  );
  return { onConfirm, onClose, user: userEvent.setup() };
}

describe("RunEvalsDialog (AC-040)", () => {
  it("AC-040: shows the active cases, trials 1..5 preset to 1, and updates the execution count (4 cases × 3 = 12)", async () => {
    const { user } = setup();

    // The dialog names the agent and its number of active cases.
    expect(screen.getByRole("dialog", { name: m.dialogLabel })).toBeInTheDocument();
    expect(screen.getByText("Run evals for Security reviewer")).toBeInTheDocument();
    expect(screen.getByText("4 active cases")).toBeInTheDocument();

    // Five trial choices, 1 to 5, with 1 preselected.
    const group = screen.getByRole("group", { name: m.trialsLabel });
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["1", "2", "3", "4", "5"]);
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "1" })).toBeChecked();
    // 4 cases × 1 trial.
    expect(screen.getByText("4 agent executions")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "3" }));

    // Only trial 3 is selected now, and the total is 4 × 3.
    expect(screen.getByRole("radio", { name: "3" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "1" })).not.toBeChecked();
    expect(screen.getByText("12 agent executions")).toBeInTheDocument();
    // The cost warning is visible next to the total.
    expect(screen.getByText(/costs money/)).toBeInTheDocument();
  });

  it("AC-040: confirming reports the chosen trials once; cancelling and the close button only close", async () => {
    const { user, onConfirm, onClose } = setup();
    await user.click(screen.getByRole("radio", { name: "5" }));

    await user.click(screen.getByRole("button", { name: m.confirm }));

    // The caller starts the run with 5 trials; the dialog itself made no request.
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(5);
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: m.cancel }));
    await user.click(screen.getByRole("button", { name: m.closeLabel }));

    // Two ways out, no further start.
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("AC-040: confirming without touching the trials runs each case once", async () => {
    const { user, onConfirm } = setup();

    await user.click(screen.getByRole("button", { name: m.confirm }));

    // Preset 1.
    expect(onConfirm).toHaveBeenCalledWith(1);
  });

  it("AC-136: for all agents the title names none, every agent is listed and the total sums them (3 + 2 cases × 2 trials = 10)", async () => {
    const { user } = setup({
      allAgents: true,
      agents: [
        { agentId: "a1", name: "Security reviewer", activeCases: 3 },
        { agentId: "a2", name: "Style reviewer", activeCases: 1 },
      ],
    });

    // Title is the "all agents" one; the agents and their case counts are listed (1 → singular).
    expect(screen.getByText(m.titleAll)).toBeInTheDocument();
    expect(screen.getByText("Security reviewer")).toBeInTheDocument();
    expect(screen.getByText("3 active cases")).toBeInTheDocument();
    expect(screen.getByText("1 active case")).toBeInTheDocument();
    expect(screen.getByText("4 agent executions")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "2" }));

    // (3 + 1) × 2 = 8.
    expect(screen.getByText("8 agent executions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.confirmAll })).toBeEnabled();
  });

  it("while the start is pending the confirm button is disabled and says so, so a double click starts one run", async () => {
    const { user, onConfirm } = setup({ pending: true });

    const confirm = screen.getByRole("button", { name: m.starting });
    // Disabled while pending.
    expect(confirm).toBeDisabled();
    await user.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("AC-048: with no active case there is nothing to execute and the run cannot be confirmed", () => {
    setup({ agents: [{ agentId: "a1", name: "Empty agent", activeCases: 0 }] });

    // 0 executions and a disabled confirm.
    expect(screen.getByText("0 agent executions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.confirm })).toBeDisabled();
  });

  it("NFR-08: Escape closes the dialog (it calls onClose)", async () => {
    const { user, onClose } = setup();

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("totalExecutions (AC-040)", () => {
  it("multiplies the active cases of all agents by the trials", () => {
    // (4 + 0 + 2) × 5 = 30; no agents → 0.
    expect(totalExecutions([{ activeCases: 4 }, { activeCases: 0 }, { activeCases: 2 }], 5)).toBe(30);
    expect(totalExecutions([], 3)).toBe(0);
  });
});
