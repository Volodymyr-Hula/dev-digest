import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlWrapper, testMessages } from "@/test/intl";
import { evalCase, evalCaseResult } from "@/test/evals";
import { CaseEditor } from "./CaseEditor";

/** Boundary faked: `fetch` (in-memory API). Real hooks, modal, form and design-system components run. */

const m = testMessages.eval.caseEditor;
const DIFF = [
  "--- a/src/config.ts",
  "+++ b/src/config.ts",
  "@@ -10,1 +10,2 @@",
  " a",
  "+b",
  "--- a/src/other.ts",
  "+++ b/src/other.ts",
  "@@ -1,1 +1,2 @@",
  " c",
  "+d",
].join("\n");

type Reply = { status?: number; body: unknown };
type Call = { method: string; path: string; body: unknown };
let calls: Call[];
let routes: (c: Call) => Reply | undefined;

beforeEach(() => {
  calls = [];
  routes = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const call: Call = {
        method: init?.method ?? "GET",
        path: new URL(url).pathname,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      const r = routes(call) ?? { status: 404, body: { error: { code: "not_found", message: "not found" } } };
      const status = r.status ?? 200;
      return { ok: status < 400, status, statusText: "", json: async () => r.body };
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const posts = (path: string) => calls.filter((c) => c.method === "POST" && c.path === path);
const puts = () => calls.filter((c) => c.method === "PUT");

function renderEditor(props: Partial<React.ComponentProps<typeof CaseEditor>> = {}) {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = (p: Partial<React.ComponentProps<typeof CaseEditor>>) => (
    <QueryClientProvider client={client}>
      <IntlWrapper>
        <CaseEditor agentId="agent-1" agentName="Security reviewer" caseId={null} onClose={onClose} {...p} />
      </IntlWrapper>
    </QueryClientProvider>
  );
  const utils = render(view(props));
  return { onClose, user: userEvent.setup(), remount: (p: typeof props) => utils.rerender(view(p)) };
}

const field = (name: string) => screen.getByRole("textbox", { name });

/** Fill a valid hand-written case: name, diff, file and lines. */
async function fillValidCase(user: ReturnType<typeof userEvent.setup>) {
  await user.type(field(m.fields.name), "stripe-key-leak");
  await user.click(field(m.fields.diff));
  await user.paste(DIFF);
  await user.selectOptions(screen.getByRole("combobox", { name: m.fields.file }), "src/config.ts");
  await user.type(field(m.fields.startLine), "10");
  await user.type(field(m.fields.endLine), "11");
}

describe("CaseEditor: a new case", () => {
  it("AC-021/AC-024: every field is reachable by its label and the stored expectation is shown as read-only JSON that follows the form", async () => {
    const { user } = renderEditor();

    const dialog = screen.getByRole("dialog", { name: m.dialogLabel });
    // Title of a new case, agent name as subtitle.
    expect(within(dialog).getByText(m.titleNew)).toBeInTheDocument();
    expect(within(dialog).getByText("Security reviewer")).toBeInTheDocument();
    // All fields by label: name, diff, PR title, PR body, notes, expectation type, file, start/end line.
    for (const label of [m.fields.name, m.fields.diff, m.fields.prTitle, m.fields.prBody, m.fields.notes, m.fields.startLine, m.fields.endLine]) {
      expect(screen.getByRole("textbox", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole("combobox", { name: m.fields.expectationType })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: m.fields.file })).toBeInTheDocument();

    // The JSON preview is labelled, not editable, and shows nulls while the form is empty.
    const json = screen.getByLabelText(m.expectationJson);
    expect(json.tagName).toBe("PRE");
    expect(JSON.parse(json.textContent!)).toEqual({ type: "must_find", file: null, start_line: null, end_line: null });

    await fillValidCase(user);

    // The preview now holds what would be stored.
    expect(JSON.parse(json.textContent!)).toEqual({ type: "must_find", file: "src/config.ts", start_line: 10, end_line: 11 });
  });

  it("AC-022: the file choices are the files of the pasted diff and follow its changes", async () => {
    const { user } = renderEditor();
    const select = screen.getByRole("combobox", { name: m.fields.file });

    // No diff yet → no files to choose.
    expect(within(select).getByRole("option", { name: m.fields.noFiles })).toBeInTheDocument();
    expect(within(select).getAllByRole("option")).toHaveLength(1);

    await user.click(field(m.fields.diff));
    await user.paste(DIFF);

    // The two files of the diff, after the prompt option.
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([m.fields.filePlaceholder, "src/config.ts", "src/other.ts"]);
  });

  it("AC-023: Must not flag offers a Whole diff choice that replaces the file and line fields", async () => {
    const { user } = renderEditor();
    // A must_find expectation has no such choice.
    expect(screen.queryByRole("checkbox", { name: m.wholeDiff })).toBeNull();

    await user.selectOptions(screen.getByRole("combobox", { name: m.fields.expectationType }), "must_not_flag");
    const whole = screen.getByRole("checkbox", { name: m.wholeDiff });
    // The choice is offered, off by default; file and lines are still there.
    expect(whole).not.toBeChecked();
    expect(screen.getByRole("combobox", { name: m.fields.file })).toBeInTheDocument();

    await user.click(whole);

    // File and line fields are gone and the JSON says whole_diff.
    expect(whole).toBeChecked();
    expect(screen.queryByRole("combobox", { name: m.fields.file })).toBeNull();
    expect(screen.queryByRole("textbox", { name: m.fields.startLine })).toBeNull();
    expect(JSON.parse(screen.getByLabelText(m.expectationJson).textContent!)).toEqual({ type: "must_not_flag", whole_diff: true });
  });

  it("AC-025: Save stays disabled until the case is valid, then posts the case to the agent and keeps the editor open as an edit", async () => {
    routes = (c) =>
      c.method === "POST" && c.path === "/agents/agent-1/eval-cases"
        ? { body: evalCase({ id: "case-9", name: "stripe-key-leak", status: "active" }) }
        : c.path === "/eval-cases/case-9"
          ? { body: evalCase({ id: "case-9", name: "stripe-key-leak", status: "active" }) }
          : undefined;
    const { user, onClose } = renderEditor();
    const save = screen.getByRole("button", { name: m.save });

    // Nothing filled in: cannot save.
    expect(save).toBeDisabled();

    await fillValidCase(user);
    expect(save).toBeEnabled();
    await user.click(save);

    // One POST with the typed case.
    await waitFor(() => expect(posts("/agents/agent-1/eval-cases")).toHaveLength(1));
    expect(posts("/agents/agent-1/eval-cases")[0]!.body).toMatchObject({
      name: "stripe-key-leak",
      input_diff: DIFF,
      expected_output: { type: "must_find", file: "src/config.ts", start_line: 10, end_line: 11 },
    });
    // The editor stays open and is now editing the saved case.
    expect(await screen.findByText(`Eval case · stripe-key-leak`)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    // The next save is an update, not a second create.
    await user.type(field(m.fields.notes), "why");
    routes = (c) => (c.method === "PUT" ? { body: evalCase({ id: "case-9" }) } : c.path === "/eval-cases/case-9" ? { body: evalCase({ id: "case-9" }) } : undefined);
    await user.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]!.path).toBe("/eval-cases/case-9");
    expect(posts("/agents/agent-1/eval-cases")).toHaveLength(1);
  });

  it("AC-035/AC-034: with Run on save on, one POST /run follows the save; a fresh editor has it off again", async () => {
    routes = (c) => {
      if (c.method === "POST" && c.path === "/agents/agent-1/eval-cases") return { body: evalCase({ id: "case-9" }) };
      if (c.method === "POST" && c.path === "/eval-cases/case-9/run") return { body: evalCaseResult({ case_id: "case-9" }) };
      if (c.path === "/eval-cases/case-9") return { body: evalCase({ id: "case-9" }) };
      return undefined;
    };
    const first = renderEditor();
    const toggle = screen.getByRole("switch", { name: m.runOnSave });
    // Off by default.
    expect(toggle).toHaveAttribute("aria-checked", "false");

    await first.user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await fillValidCase(first.user);
    await first.user.click(screen.getByRole("button", { name: m.save }));

    // Exactly one run request after the save, none before it.
    await waitFor(() => expect(posts("/eval-cases/case-9/run")).toHaveLength(1));
    const order = calls.map((c) => `${c.method} ${c.path}`);
    expect(order.indexOf("POST /eval-cases/case-9/run")).toBeGreaterThan(order.indexOf("POST /agents/agent-1/eval-cases"));
    // The run's answer is displayed as the last result.
    expect(await screen.findByText(m.lastResult.status.passed)).toBeInTheDocument();

    // Close and reopen: a new editor starts with the switch off (the choice is not remembered).
    cleanup();
    renderEditor();
    expect(screen.getByRole("switch", { name: m.runOnSave })).toHaveAttribute("aria-checked", "false");
  });

  it("AC-030: a rejected save (422 naming a field) keeps the editor open and the input, and shows the error at that field", async () => {
    routes = (c) =>
      c.method === "POST"
        ? {
            status: 422,
            body: { error: { code: "validation_failed", message: "file not in diff", details: { field: "expected_output.file" } } },
          }
        : undefined;
    const { user, onClose } = renderEditor();
    await fillValidCase(user);

    await user.click(screen.getByRole("button", { name: m.save }));

    // The message of that field appears and the file control is flagged invalid.
    expect(await screen.findByText(m.errors.expected_file)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: m.fields.file })).toBeInvalid();
    // Nothing was lost and the editor is still the new-case editor.
    expect(onClose).not.toHaveBeenCalled();
    expect(field(m.fields.name)).toHaveValue("stripe-key-leak");
    expect(field(m.fields.diff)).toHaveValue(DIFF);
    expect(screen.getByText(m.titleNew)).toBeInTheDocument();
    // Editing a field clears the error so the user can resubmit.
    await user.type(field(m.fields.notes), "x");
    expect(screen.queryByText(m.errors.expected_file)).toBeNull();
  });

  it("NFR-01: a diff over 200 KB is refused in the form with a message that names the limit", async () => {
    const { user } = renderEditor();
    await fillValidCase(user);
    const diff = field(m.fields.diff);
    // 70K three-byte characters: fewer characters than the limit, but more bytes.
    fireEvent.change(diff, { target: { value: `${DIFF}${"€".repeat(70_000)}` } });

    // The server would cut off a much larger body before it could name the limit.
    expect(screen.getByText(/200 KB/)).toBeInTheDocument();
    expect(diff).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: m.save })).toBeDisabled();
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });

  it("AC-031: closing with unsaved changes asks first; keeping the edits leaves it open, discarding closes it", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const { user, onClose } = renderEditor();

    // Closing a clean editor needs no question.
    await user.click(screen.getByRole("button", { name: m.closeLabel }));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.type(field(m.fields.name), "half-typed");
    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByRole("button", { name: m.cancel }));

    // The user is asked; "no" keeps the editor open with the text.
    expect(confirmSpy).toHaveBeenCalledWith(m.unsaved.text);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(field(m.fields.name)).toHaveValue("half-typed");

    // Escape goes through the same question (NFR-08 subject to AC-031); "yes" closes.
    confirmSpy.mockReturnValueOnce(true);
    await user.keyboard("{Escape}");
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("AC-036: Run case is disabled for an unsaved new case", () => {
    renderEditor();

    // No saved case → nothing to run.
    expect(screen.getByRole("button", { name: m.runCase })).toBeDisabled();
  });

  it("an empty name is reported only after the user has left the field", async () => {
    const { user } = renderEditor();
    expect(screen.queryByText(m.errors.name)).toBeNull();

    await user.click(field(m.fields.name));
    await user.tab();

    expect(screen.getByText(m.errors.name)).toBeInTheDocument();
  });
});

describe("CaseEditor: an existing case", () => {
  const stored = (o = {}) => evalCase({ id: "case-1", name: "stripe-key-leak", status: "active", ...o });
  const serve = (c: ReturnType<typeof evalCase>) => {
    routes = (call) => (call.method === "GET" && call.path === `/eval-cases/${c.id}` ? { body: c } : undefined);
  };

  it("loads the case, fills the form from it and runs it only when unchanged (AC-036)", async () => {
    serve(stored({ notes: "watch the key" }));
    routes = ((prev) => (c: Call) =>
      c.method === "POST" && c.path === "/eval-cases/case-1/run" ? { body: evalCaseResult({ status: "failed" }) } : prev(c))(routes);
    const { user } = renderEditor({ caseId: "case-1" });

    // While loading there is a status, then the form with stored values.
    expect(screen.getByRole("status", { name: testMessages.eval.common.loading })).toBeInTheDocument();
    expect(await screen.findByRole("textbox", { name: m.fields.name })).toHaveValue("stripe-key-leak");
    expect(field(m.fields.notes)).toHaveValue("watch the key");
    expect(screen.getByRole("combobox", { name: m.fields.file })).toHaveValue("src/config.ts");
    expect(field(m.fields.startLine)).toHaveValue("10");
    // Unchanged → Run case is available; after an edit it is not, and says why.
    const run = screen.getByRole("button", { name: m.runCase });
    expect(run).toBeEnabled();
    await user.type(field(m.fields.notes), "!");
    expect(run).toBeDisabled();
    expect(run).toHaveAttribute("title", m.runDisabledUnsaved);
  });

  it("AC-036: Run case on a saved, unchanged case posts one run and shows its result", async () => {
    serve(stored());
    routes = ((prev) => (c: Call) =>
      c.method === "POST" && c.path === "/eval-cases/case-1/run" ? { body: evalCaseResult({ status: "failed" }) } : prev(c))(routes);
    const { user } = renderEditor({ caseId: "case-1" });
    await screen.findByRole("textbox", { name: m.fields.name });

    await user.click(screen.getByRole("button", { name: m.runCase }));

    // One run request; its status is shown in the Last result block.
    await waitFor(() => expect(posts("/eval-cases/case-1/run")).toHaveLength(1));
    const last = await screen.findByRole("region", { name: m.lastResult.heading });
    expect(within(last).getByText(m.lastResult.status.failed)).toBeInTheDocument();
  });

  it("AC-013: a draft case says so and Confirm draft posts to /confirm; an active case has no such button", async () => {
    serve(stored({ status: "draft" }));
    routes = ((prev) => (c: Call) =>
      c.method === "POST" && c.path === "/eval-cases/case-1/confirm" ? { body: stored({ status: "active" }) } : prev(c))(routes);
    const { user } = renderEditor({ caseId: "case-1" });

    // Draft notice and button.
    expect(await screen.findByText(m.draftNotice)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: m.confirmDraft }));
    await waitFor(() => expect(posts("/eval-cases/case-1/confirm")).toHaveLength(1));
    // Once active the notice goes away.
    await waitFor(() => expect(screen.queryByText(m.draftNotice)).toBeNull());
    cleanup();

    serve(stored({ status: "active" }));
    renderEditor({ caseId: "case-1" });
    await screen.findByRole("textbox", { name: m.fields.name });
    expect(screen.queryByRole("button", { name: m.confirmDraft })).toBeNull();
  });

  it("AC-013: Confirm draft is disabled while the form has unsaved edits", async () => {
    serve(stored({ status: "draft" }));
    const { user } = renderEditor({ caseId: "case-1" });
    await screen.findByText(m.draftNotice);

    await user.type(field(m.fields.notes), "edit");

    // Confirming would activate the stored copy, not what is on screen.
    expect(screen.getByRole("button", { name: m.confirmDraft })).toBeDisabled();
  });

  it("AC-081/AC-080: the last result lists every finding with its outcome in words, and marks a stale result", async () => {
    const finding = (outcome: "matched" | "false_positive" | "unlabelled" | "invalid_citation", title: string) => ({
      file: "src/config.ts",
      start_line: 11,
      end_line: 12,
      severity: "BLOCKER" as const,
      category: "security",
      title,
      rationale: `why ${title}`,
      outcome,
      drop_reason: outcome === "invalid_citation" ? "line outside the diff" : null,
    });
    const result = evalCaseResult({
      status: "failed",
      stale: true,
      trials: [
        {
          index: 0,
          passed: false,
          error: null,
          duration_ms: 1800,
          cost_usd: 0.01,
          findings: [finding("matched", "F1"), finding("false_positive", "F2"), finding("unlabelled", "F3"), finding("invalid_citation", "F4")],
        },
      ],
    });
    serve(stored({ last_result: result }));
    renderEditor({ caseId: "case-1" });

    const last = await screen.findByRole("region", { name: m.lastResult.heading });

    // Four outcome labels by text, not colour, each next to its finding.
    const o = m.lastResult.outcomes;
    for (const [label, title] of [[o.matched, "F1"], [o.false_positive, "F2"], [o.unlabelled, "F3"], [o.invalid_citation, "F4"]] as const) {
      const item = within(last).getByText(title).closest("li") as HTMLElement;
      expect(within(item).getByText(label)).toBeInTheDocument();
    }
    // The dropped finding shows why, the trial and the location read as plain text.
    expect(within(last).getByText("Dropped: line outside the diff")).toBeInTheDocument();
    expect(within(last).getByText("Trial 1")).toBeInTheDocument();
    expect(within(last).getAllByText("src/config.ts:11-12")).toHaveLength(4);
    expect(within(last).getByText("1.2s")).toBeInTheDocument();
    // AC-080: the result is marked as made before the last edit.
    expect(within(last).getByText(m.lastResult.editedSinceLastRun)).toBeInTheDocument();
  });

  it("AC-081: a case with no last result says it has not been run; an errored trial shows its error", async () => {
    serve(stored({ last_result: null }));
    renderEditor({ caseId: "case-1" });
    expect(await screen.findByText(m.lastResult.none)).toBeInTheDocument();
    cleanup();

    serve(
      stored({
        last_result: evalCaseResult({
          status: "errored",
          error: "provider down",
          trials: [{ index: 0, passed: false, findings: [], error: "timeout", duration_ms: 10, cost_usd: null }],
        }),
      }),
    );
    renderEditor({ caseId: "case-1" });
    const last = await screen.findByRole("region", { name: m.lastResult.heading });
    expect(within(last).getByText("Errored: provider down")).toBeInTheDocument();
    expect(within(last).getByText("Error: timeout")).toBeInTheDocument();
  });

  it("NFR-10: model text and PR text containing HTML are shown as text and never become elements", async () => {
    const hostile = '<img src=x onerror="window.__pwned=1">';
    const result = evalCaseResult({
      trials: [
        {
          index: 0,
          passed: false,
          error: null,
          duration_ms: 1,
          cost_usd: null,
          findings: [
            {
              file: "src/config.ts",
              start_line: 1,
              end_line: 1,
              severity: "BLOCKER",
              category: "security",
              title: hostile,
              rationale: hostile,
              outcome: "unlabelled",
              drop_reason: null,
            },
          ],
        },
      ],
    });
    serve(stored({ last_result: result, input_meta: { title: hostile, body: hostile }, notes: hostile }));
    renderEditor({ caseId: "case-1" });

    const last = await screen.findByRole("region", { name: m.lastResult.heading });

    // The raw markup is visible as text (title and rationale) and no <img> exists anywhere.
    expect(within(last).getAllByText(hostile)).toHaveLength(2);
    expect(document.querySelector("img")).toBeNull();
    // The PR title field holds it as a value, not as markup.
    expect(field(m.fields.prTitle)).toHaveValue(hostile);
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it("shows an error with Retry when the case cannot be loaded, and loads it after a retry", async () => {
    routes = () => ({ status: 500, body: { error: { code: "boom", message: "server down" } } });
    const { user } = renderEditor({ caseId: "case-1" });

    const retry = await screen.findByRole("button", { name: testMessages.eval.common.retry });
    expect(screen.getByText(testMessages.eval.common.loadError)).toBeInTheDocument();

    serve(stored());
    await user.click(retry);

    expect(await screen.findByRole("textbox", { name: m.fields.name })).toHaveValue("stripe-key-leak");
  });
});
