import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentColumn } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { finding, makeColumn } from "@/test/multi-agent";
import { AgentColumnCard } from "./AgentColumnCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderCard(column: AgentColumn) {
  const onOpenFinding = vi.fn();
  const onOpenTrace = vi.fn();
  render(
    <IntlWrapper>
      <AgentColumnCard column={column} onOpenFinding={onOpenFinding} onOpenTrace={onOpenTrace} />
    </IntlWrapper>,
  );
  return { onOpenFinding, onOpenTrace };
}

describe("AgentColumnCard", () => {
  it("shows a finished agent's status, numbers and findings and opens a finding or the trace", async () => {
    const user = userEvent.setup();
    const { onOpenFinding, onOpenTrace } = renderCard(
      makeColumn({
        run_id: "r1",
        agent_name: "Security",
        score: 42,
        duration_ms: 8200,
        cost_usd: 0.06,
        findings: [
          finding({ id: "f1", severity: "CRITICAL", title: "Hardcoded <b>secret</b>" }),
          finding({ id: "f2", severity: "SUGGESTION", title: "Unclear name" }),
        ],
      }),
    );
    const card = within(screen.getByRole("region", { name: "Security — done" }));

    // The column names the agent and its status as text (AC-039, AC-040, NFR-03).
    expect(card.getByText("Security")).toBeInTheDocument();
    expect(card.getByText("done")).toBeInTheDocument();
    // Duration and cost of the run (AC-039).
    expect(card.getByText("8.2s")).toBeInTheDocument();
    expect(card.getByText("$0.060")).toBeInTheDocument();
    // The score is readable as text by assistive technology (AC-039).
    expect(card.getByRole("img", { name: "Score 42" })).toBeInTheDocument();
    // The finding count (AC-039).
    expect(card.getByText("2 findings")).toBeInTheDocument();
    // Severity is written out, not only coloured (NFR-03); a title from the model is plain text.
    const critical = card.getByRole("button", { name: "Open Critical finding: Hardcoded <b>secret</b>" });
    expect(critical).toHaveTextContent("Critical");
    expect(critical).toHaveTextContent("Hardcoded <b>secret</b>");
    // A finished agent with findings shows no empty message.
    expect(card.queryByText("No findings.")).not.toBeInTheDocument();

    await user.click(card.getByRole("button", { name: "Open Suggestion finding: Unclear name" }));
    // Activating a finding asks for exactly that finding (AC-059).
    expect(onOpenFinding.mock.calls).toEqual([["f2"]]);

    await user.click(card.getByRole("button", { name: "View trace of Security" }));
    // View trace opens this agent run's trace (AC-043).
    expect(onOpenTrace).toHaveBeenCalledTimes(1);
  });

  it.each(["queued", "running", "failed", "cancelled"] as const)(
    "states the %s status as text and does not present it as a clean result",
    (status) => {
      renderCard(makeColumn({ run_id: "r1", agent_name: "Security", status }));
      const card = within(screen.getByRole("region", { name: `Security — ${status}` }));

      // Each of the statuses is readable as text (AC-040, EC-03, NFR-03).
      expect(card.getByText(status)).toBeInTheDocument();
      // "No findings." belongs to a finished agent only (AC-048).
      expect(card.queryByText("No findings.")).not.toBeInTheDocument();
      // No result, so no score.
      expect(card.queryByRole("img", { name: /score/i })).not.toBeInTheDocument();
      // The trace of the run stays reachable (AC-043, AC-044).
      expect(card.getByRole("button", { name: "View trace of Security" })).toBeInTheDocument();
    },
  );

  it("shows a failed agent's reason as plain text", () => {
    const reason = 'Provider error: <img src="x"> **429** rate limited';
    renderCard(makeColumn({ run_id: "r1", agent_name: "Security", status: "failed", error: reason }));

    // The failure reason is shown, with provider text rendered literally (AC-042, Untrusted inputs).
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it("says 'No findings.' for a clean run and shows a dash for an unknown cost", () => {
    renderCard(makeColumn({ run_id: "r1", agent_name: "General", cost_usd: null, findings: [] }));
    const card = within(screen.getByRole("region", { name: "General — done" }));

    // A finished agent with nothing to report says so (AC-048).
    expect(card.getByText("No findings.")).toBeInTheDocument();
    // An unpriced model shows a dash, never "$0" (EC-09).
    expect(card.getByText("—")).toBeInTheDocument();
    expect(card.queryByText("$0")).not.toBeInTheDocument();
  });

  it("keeps the full value of a long agent name, title and path available on hover", () => {
    const agent = "An extraordinarily thorough security and compliance reviewer";
    const title = "A very long finding title that cannot possibly fit into one narrow column";
    const file = "server/src/modules/reviews/repository/very-long-file-name.repo.ts";
    renderCard(
      makeColumn({
        run_id: "r1",
        agent_name: agent,
        findings: [finding({ id: "f1", title, file, start_line: 11, end_line: 15 })],
      }),
    );

    // Truncated values carry the full text in their tooltip (EC-13).
    expect(screen.getByTitle(agent)).toHaveTextContent(agent);
    expect(screen.getByTitle(title)).toHaveTextContent(title);
    expect(screen.getByTitle(`${file}:11-15`)).toHaveTextContent(`${file}:11-15`);
  });
});
