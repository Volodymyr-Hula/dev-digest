import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentColumn, Conflict } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { finding, makeColumn, makeConflict, makeTake } from "@/test/multi-agent";
import { DisagreementBlock } from "./DisagreementBlock";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SECURITY = makeColumn({
  run_id: "r-sec",
  agent_name: "Security",
  findings: [
    finding({ id: "f-sqli", severity: "CRITICAL", title: "SQL injection", rationale: "Input is concatenated." }),
    finding({ id: "f-log", severity: "SUGGESTION", title: "Query is logged", rationale: "Logs may hold input." }),
    finding({ id: "f-key", severity: "WARNING", title: "Key in code", rationale: "Rotate it.", start_line: 30, end_line: 34 }),
  ],
});
const PERF = makeColumn({
  run_id: "r-perf",
  agent_name: "Performance",
  findings: [
    finding({ id: "f-key2", severity: "WARNING", title: "Secret read per call", rationale: "Cache it.", start_line: 34, end_line: 34 }),
  ],
});
const GENERAL = makeColumn({ run_id: "r-gen", agent_name: "General" });
const STYLE = makeColumn({ run_id: "r-sty", agent_name: "Style", status: "failed", error: "Timed out" });
const COLUMNS = [SECURITY, PERF, GENERAL, STYLE];

const CONTESTED = makeConflict({
  title: "SQL injection",
  is_conflict: true,
  takes: [
    makeTake(SECURITY, "CRITICAL", ["f-sqli", "f-log"]),
    makeTake(PERF, "ignored"),
    makeTake(GENERAL, "ignored"),
    makeTake(STYLE, "no_result"),
  ],
});
const AGREED = makeConflict({
  title: "Key in code",
  start_line: 30,
  end_line: 34,
  is_conflict: false,
  takes: [makeTake(SECURITY, "WARNING", ["f-key"]), makeTake(PERF, "WARNING", ["f-key2"])],
});

function renderBlock(columns: AgentColumn[] = COLUMNS, conflicts: Conflict[] = [CONTESTED, AGREED]) {
  const onOpenFinding = vi.fn();
  render(
    <IntlWrapper>
      <DisagreementBlock columns={columns} conflicts={conflicts} onOpenFinding={onOpenFinding} />
    </IntlWrapper>,
  );
  return { onOpenFinding };
}

const CONTESTED_NAME = "SQL injection at src/app.ts:10";
const AGREED_NAME = "Key in code at src/app.ts:30-34";

describe("DisagreementBlock", () => {
  it("shows each agent's verdict and the original findings behind it, and opens a finding", async () => {
    const user = userEvent.setup();
    const { onOpenFinding } = renderBlock();
    const block = within(screen.getByRole("region", { name: "Where agents disagree" }));
    const group = within(block.getByRole("article", { name: CONTESTED_NAME }));

    // Every agent of the run appears once in the group (AC-063).
    for (const agent of ["Security", "Performance", "General", "Style"]) {
      expect(group.getByText(agent)).toBeInTheDocument();
    }
    // A finished agent with nothing here "did not flag", with no reason added (AC-065).
    const silent = group.getAllByText("did not flag");
    expect(silent).toHaveLength(2);
    expect(silent[0]!.parentElement!.textContent).toBe("Performancedid not flag");
    expect(silent[1]!.parentElement!.textContent).toBe("Generaldid not flag");
    // A failed agent has "no result" instead, so it does not look like it saw no problem (AC-066).
    expect(group.getByText("no result").parentElement!.textContent).toBe("Styleno result");
    // The disagreement is stated in words (NFR-03, AC-067).
    expect(group.getByText("Conflict")).toBeInTheDocument();
    // Both original findings of one agent stay, each with severity and rationale (AC-062).
    expect(group.getByRole("button", { name: "Open finding: SQL injection" })).toHaveTextContent("SQL injection");
    expect(group.getByRole("button", { name: "Open finding: Query is logged" })).toHaveTextContent("Query is logged");
    expect(group.getByText("Input is concatenated.")).toBeInTheDocument();
    expect(group.getByText("Logs may hold input.")).toBeInTheDocument();
    // The verdict (highest severity) and that finding's severity are both written out (NFR-03, AC-064).
    expect(group.getAllByText("Critical")).toHaveLength(2);
    expect(group.getByText("Suggestion")).toBeInTheDocument();

    const agreed = within(block.getByRole("article", { name: AGREED_NAME }));
    // A group the agents agree on carries no conflict mark (AC-067).
    expect(agreed.queryByText("Conflict")).not.toBeInTheDocument();

    await user.click(agreed.getByRole("button", { name: "Open finding: Secret read per call" }));
    // The finding is opened under the agent run that reported it (AC-059).
    expect(onOpenFinding.mock.calls).toEqual([["r-perf", "f-key2"]]);
  });

  it("lists every group until 'Show only conflicts' is switched on by keyboard", async () => {
    const user = userEvent.setup();
    renderBlock();
    const toggle = screen.getByRole("switch", { name: "Show only conflicts" });

    // Off by default: every group is listed (AC-068).
    expect(toggle).not.toBeChecked();
    expect(screen.getByRole("article", { name: CONTESTED_NAME })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: AGREED_NAME })).toBeInTheDocument();

    toggle.focus();
    await user.keyboard(" ");

    // On: only the groups marked as a conflict remain (AC-069, NFR-04).
    expect(toggle).toBeChecked();
    expect(screen.getByRole("article", { name: CONTESTED_NAME })).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: AGREED_NAME })).not.toBeInTheDocument();

    await user.keyboard("{Enter}");

    // Off again: the full list returns (AC-068).
    expect(screen.getByRole("article", { name: AGREED_NAME })).toBeInTheDocument();
  });

  it.each([
    ["a single-agent run", [SECURITY]],
    ["one finished agent and one failed", [SECURITY, STYLE]],
    ["one finished agent and one still running", [SECURITY, makeColumn({ run_id: "r-x", status: "running" })]],
    ["no finished agent", [STYLE, makeColumn({ run_id: "r-x", status: "queued" })]],
  ])("says a comparison needs two completed agents: %s", (_case, columns) => {
    renderBlock(columns as AgentColumn[], [CONTESTED]);

    // Fewer than two done agents: the block states why there is no comparison (AC-071, EC-01).
    expect(screen.getByText("At least two completed agents are needed for a comparison.")).toBeInTheDocument();
    // No group is offered as a comparison.
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });
});
