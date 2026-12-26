import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { IntlWrapper, testMessages } from "@/test/intl";
import { finding } from "@/test/findings";
import { evalCase } from "@/test/evals";
import { apiError, deferred, installFetch, jsonResponse, type FetchCall } from "@/test/project-context";
import { FindingEvalCases } from "./FindingEvalCases";

const msg = testMessages.eval;
const DECIDED_AT = "2026-12-01T10:00:00.000Z";

const ACCEPTED = finding({ id: "f1", title: "Hardcoded key", accepted_at: DECIDED_AT });
const DISMISSED = finding({ id: "f2", title: "Unused import", dismissed_at: DECIDED_AT });

function renderCards(findings: FindingRecord[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <FindingEvalCases>
          {findings.map((f) => (
            <FindingCard key={f.id} f={f} defaultExpanded onAction={() => {}} />
          ))}
        </FindingEvalCases>
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

const posts = (calls: FetchCall[]) => calls.filter((c) => c.method === "POST");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FindingEvalCases", () => {
  it("AC-007: a draft answer opens the Case Editor on that draft", async () => {
    const calls = installFetch({
      "POST /findings/f1/eval-case": () => jsonResponse(evalCase({ id: "case-9", name: "unused-import", status: "draft" }), 201),
      "GET /eval-cases/case-9": () => jsonResponse(evalCase({ id: "case-9", name: "unused-import", status: "draft" })),
    });
    const user = userEvent.setup();
    renderCards([ACCEPTED]);

    await user.click(screen.getByRole("button", { name: msg.findingCase.create }));

    // The draft comes back from the finding's own endpoint and its editor opens as a dialog.
    const dialog = await screen.findByRole("dialog", { name: msg.caseEditor.dialogLabel });
    expect(dialog).toBeInTheDocument();
    expect(await screen.findByDisplayValue("unused-import")).toBeInTheDocument();
    expect(posts(calls).map((c) => c.path)).toEqual(["/findings/f1/eval-case"]);

    // Closing the editor removes the dialog and leaves the card as it was.
    await user.click(screen.getByRole("button", { name: msg.caseEditor.closeLabel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Hardcoded key")).toBeInTheDocument();
    // NFR-08: focus returns to the button that started the conversion, although it was disabled meanwhile.
    expect(screen.getByRole("button", { name: msg.findingCase.create })).toHaveFocus();
  });

  it("an active answer opens no editor", async () => {
    const calls = installFetch({
      "POST /findings/f1/eval-case": () => jsonResponse(evalCase({ id: "case-3", status: "active" })),
    });
    const user = userEvent.setup();
    renderCards([ACCEPTED]);

    await user.click(screen.getByRole("button", { name: msg.findingCase.create }));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    // Wait for the request to settle: the button returns from "Creating…" to its label.
    await screen.findByRole("button", { name: msg.findingCase.create });

    // Only a draft needs the editor; an existing active case is reached through "View eval case".
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("'View eval case' opens the editor on the finding's existing case without creating one", async () => {
    const calls = installFetch({
      "GET /eval-cases/case-5": () => jsonResponse(evalCase({ id: "case-5", name: "existing-case", status: "active" })),
    });
    const user = userEvent.setup();
    renderCards([{ ...DISMISSED, eval_case_id: "case-5" }]);

    await user.click(screen.getByRole("button", { name: msg.findingCase.view }));

    // The editor shows the existing case loaded by id.
    await screen.findByRole("dialog", { name: msg.caseEditor.dialogLabel });
    expect(await screen.findByDisplayValue("existing-case")).toBeInTheDocument();
    // Viewing never sends a write.
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });

  it("a double click on the button sends one POST", async () => {
    const gate = deferred<Response>();
    const calls = installFetch({
      "POST /findings/f1/eval-case": () => gate.promise,
      "GET /eval-cases/case-9": () => jsonResponse(evalCase({ id: "case-9", status: "draft" })),
    });
    const user = userEvent.setup();
    renderCards([ACCEPTED]);

    await user.dblClick(screen.getByRole("button", { name: msg.findingCase.create }));

    // Two clicks in a row create one case: a second request would duplicate or race the first.
    expect(posts(calls)).toHaveLength(1);
    // While it is in flight the button reads "Creating…" and is disabled.
    expect(await screen.findByRole("button", { name: msg.findingCase.creating })).toBeDisabled();

    gate.resolve(jsonResponse(evalCase({ id: "case-9", status: "draft" }), 201));
    await screen.findByRole("dialog", { name: msg.caseEditor.dialogLabel });
    expect(posts(calls)).toHaveLength(1);
  });

  it("while one finding is being converted, a click on another finding's button sends nothing", async () => {
    const gate = deferred<Response>();
    const calls = installFetch({
      "POST /findings/f1/eval-case": () => gate.promise,
      "POST /findings/f2/eval-case": () => jsonResponse(evalCase({ id: "case-2", status: "active" })),
    });
    const user = userEvent.setup();
    renderCards([ACCEPTED, DISMISSED]);
    const buttons = screen.getAllByRole("button", { name: msg.findingCase.create });

    await user.click(buttons[0]!);
    await screen.findByRole("button", { name: msg.findingCase.creating });
    await user.click(buttons[1]!);

    // Only the first conversion is sent; the second card's button is blocked while one is pending.
    expect(posts(calls).map((c) => c.path)).toEqual(["/findings/f1/eval-case"]);
    expect(buttons[1]).toBeDisabled();
  });

  it("a failed conversion opens no editor and the button can be pressed again", async () => {
    let fail = true;
    const calls = installFetch({
      "POST /findings/f1/eval-case": () =>
        fail ? apiError(500) : jsonResponse(evalCase({ id: "case-3", status: "active" })),
    });
    const user = userEvent.setup();
    renderCards([ACCEPTED]);

    await user.click(screen.getByRole("button", { name: msg.findingCase.create }));
    const retry = await screen.findByRole("button", { name: msg.findingCase.create });
    await waitFor(() => expect(retry).toBeEnabled());

    // A failure leaves no editor behind.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fail = false;
    await user.click(retry);
    // The in-flight guard was released by the failure: a second attempt sends a new request.
    await waitFor(() => expect(posts(calls)).toHaveLength(2));
  });
});
