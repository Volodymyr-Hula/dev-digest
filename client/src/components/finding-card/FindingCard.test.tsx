import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FindingRecord } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { FindingCard } from "./FindingCard";
import { EvalCaseContext, type EvalCaseActions } from "./EvalCaseContext";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(<IntlWrapper>{ui}</IntlWrapper>);
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Reject"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });
});

describe("FindingCard — eval case action", () => {
  const DECIDED: FindingRecord = { ...FINDING, accepted_at: "2026-12-01T10:00:00.000Z" };

  function withActions(f: FindingRecord, over: Partial<EvalCaseActions> = {}) {
    const actions: EvalCaseActions = { convert: vi.fn(), view: vi.fn(), pendingId: null, ...over };
    renderWithIntl(
      <EvalCaseContext.Provider value={actions}>
        <FindingCard f={f} defaultExpanded onAction={() => {}} />
      </EvalCaseContext.Provider>,
    );
    return actions;
  }

  it("AC-001: shows 'Turn into eval case' next to Accept and Reject, and converts the finding on click", async () => {
    const user = userEvent.setup();
    const actions = withActions(DECIDED);

    const button = screen.getByRole("button", { name: "Turn into eval case" });
    // The new action sits in the same action row as Accept and Reject.
    // (the button is wrapped in a span that also holds the hint, so compare the wrapper's parent).
    expect(button.parentElement!.parentElement).toBe(screen.getByRole("button", { name: "Accept" }).parentElement);
    // A decided finding can be converted.
    expect(button).toBeEnabled();

    await user.click(button);

    // Clicking asks the provider to convert exactly this finding.
    expect(actions.convert).toHaveBeenCalledTimes(1);
    expect(actions.convert).toHaveBeenCalledWith("f1");
    // The click must not bubble to the header and collapse the card.
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
  });

  it("AC-002: an undecided finding gets a disabled button explained by 'Accept or dismiss first'", async () => {
    const user = userEvent.setup();
    const actions = withActions(FINDING);

    const button = screen.getByRole("button", { name: "Turn into eval case" });
    // Neither accepted nor dismissed: the action is disabled.
    expect(button).toBeDisabled();
    // The hint is visible and tied to the button for assistive tech.
    const hint = screen.getByText("Accept or dismiss first");
    expect(hint).toBeVisible();
    expect(button).toHaveAccessibleDescription("Accept or dismiss first");

    await user.click(button);
    // A disabled button never converts.
    expect(actions.convert).not.toHaveBeenCalled();
  });

  it("AC-008: a finding with a case offers 'View eval case' instead, and it opens that case", async () => {
    const user = userEvent.setup();
    const actions = withActions({ ...DECIDED, eval_case_id: "case-7" });

    // The create action is replaced, not duplicated.
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "View eval case" }));

    // Viewing opens the finding's own case and creates nothing.
    expect(actions.view).toHaveBeenCalledWith("case-7");
    expect(actions.convert).not.toHaveBeenCalled();
  });

  it("EC-05: a dismissed finding that has a case still shows 'View eval case'", () => {
    withActions({ ...FINDING, dismissed_at: "2026-12-01T10:00:00.000Z", eval_case_id: "case-7" });

    // Flipping accept/dismiss leaves the case alone, so the card keeps offering it.
    expect(screen.getByRole("button", { name: "View eval case" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).not.toBeInTheDocument();
  });

  it("a finding being converted shows 'Creating…' and every other card's button is disabled", () => {
    withActions(DECIDED, { pendingId: "f1" });
    // The pending finding's own button shows progress and cannot be pressed again.
    expect(screen.getByRole("button", { name: "Creating…" })).toBeDisabled();
    cleanup();

    withActions(DECIDED, { pendingId: "other-finding" });
    // While another finding is being converted this one is blocked too (one conversion at a time).
    expect(screen.getByRole("button", { name: "Turn into eval case" })).toBeDisabled();
  });

  it("without an EvalCaseContext provider the card shows no eval action, even for a finding with a case", () => {
    renderWithIntl(<FindingCard f={{ ...DECIDED, eval_case_id: "case-7" }} defaultExpanded onAction={() => {}} />);

    // Cards rendered outside the PR page (no provider) keep only Accept and Reject.
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "View eval case" })).not.toBeInTheDocument();
    expect(screen.queryByText("Accept or dismiss first")).not.toBeInTheDocument();
  });

  it("a collapsed card does not show the eval action", () => {
    const actions: EvalCaseActions = { convert: vi.fn(), view: vi.fn(), pendingId: null };
    renderWithIntl(
      <EvalCaseContext.Provider value={actions}>
        <FindingCard f={DECIDED} onAction={() => {}} />
      </EvalCaseContext.Provider>,
    );

    // The action lives in the expanded body only.
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).not.toBeInTheDocument();
  });
});

describe("FindingCard — severity as text (NFR-03, AC-052)", () => {
  const LABELS = [
    ["CRITICAL", "Critical"],
    ["WARNING", "Warning"],
    ["SUGGESTION", "Suggestion"],
  ] as const;

  it.each(LABELS)("with severityLabel a %s finding reads '%s'", (severity, label) => {
    renderWithIntl(<FindingCard f={{ ...FINDING, severity }} severityLabel />);
    expect(screen.getByText(label)).toBeVisible();
  });

  it("AC-052: a collapsed labelled card shows severity, category, title, file and lines, and confidence", () => {
    renderWithIntl(<FindingCard f={{ ...FINDING, end_line: 14 }} severityLabel />);

    expect(screen.getByText("Critical")).toBeInTheDocument();
    expect(screen.getByText("security")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
    expect(screen.getByText("src/config.ts:11-14")).toBeInTheDocument();
    expect(screen.getByText("95% conf")).toBeInTheDocument();
  });
});

describe("FindingCard — Learn (AC-054, AC-058)", () => {
  it("without the new props the card is unchanged: no severity text, only Accept and Reject", () => {
    renderWithIntl(<FindingCard f={{ ...FINDING, memory_id: "m1" }} defaultExpanded onAction={() => {}} />);

    expect(screen.queryByText(/^critical$/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /learn/i })).not.toBeInTheDocument();
    const actionRow = screen.getByRole("button", { name: "Accept" }).parentElement!;
    expect(
      within(actionRow)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Accept", "Reject"]);
  });

  it("offers 'Learn', which asks for the learn action and keeps the card expanded", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} learn />);

    await user.click(screen.getByRole("button", { name: "Learn" }));

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith("learn");
    expect(screen.getByRole("button", { name: "Learn" })).toBeInTheDocument();
  });

  it("AC-058: a finding with a memory entry reads 'Learned' and cannot be pressed", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={{ ...FINDING, memory_id: "m1" }} defaultExpanded onAction={onAction} learn />);

    const learned = screen.getByRole("button", { name: "Learned" });
    expect(learned).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Learn" })).not.toBeInTheDocument();
    await user.click(learned);
    expect(onAction).not.toHaveBeenCalled();
  });

  it("cannot be pressed while an action on the finding is pending", () => {
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={() => {}} learn pending />);
    expect(screen.getByRole("button", { name: "Learn" })).toBeDisabled();
  });
});
