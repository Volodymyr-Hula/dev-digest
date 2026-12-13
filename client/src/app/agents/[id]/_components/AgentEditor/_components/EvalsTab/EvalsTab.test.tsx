import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, EvalAgentDashboard, EvalCaseSummary } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { deferred, installFetch, jsonResponse, apiError, type FetchCall } from "@/test/project-context";
import {
  evalAgentDashboard,
  evalCase,
  evalCaseResult,
  evalCaseSummary,
  evalRunRecord,
} from "@/test/evals";
import { EvalsTab } from "./EvalsTab";

const msg = testMessages.eval;

const AGENT: Agent = {
  id: "agent-1",
  name: "Security reviewer",
  description: "",
  provider: "anthropic",
  model: "claude-sonnet-4",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 3,
  skill_count: 0,
};

const STRIPE = evalCaseSummary({
  id: "case-1",
  name: "stripe-key-leak",
  status: "active",
  expected_output: { type: "must_find", file: "src/config.ts", start_line: 10, end_line: 12 },
  last_result: evalCaseResult({ status: "passed", stale: true }),
});
const CLEAN = evalCaseSummary({
  id: "case-2",
  name: "clean-refactor",
  status: "draft",
  expected_output: { whole_diff: true } as EvalCaseSummary["expected_output"],
  last_result: null,
});

interface Opts {
  cases?: EvalCaseSummary[] | "error";
  dashboard?: EvalAgentDashboard;
  extra?: Record<string, (call: FetchCall) => Response | Promise<Response>>;
}

function setup({ cases = [STRIPE, CLEAN], dashboard = evalAgentDashboard(), extra = {} }: Opts = {}) {
  return installFetch({
    "GET /agents/agent-1/eval-cases": () => (cases === "error" ? apiError(500) : jsonResponse(cases)),
    "GET /agents/agent-1/eval-dashboard": () => jsonResponse(dashboard),
    ...extra,
  });
}

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <EvalsTab agent={AGENT} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

const writes = (calls: FetchCall[]) => calls.filter((c) => c.method !== "GET");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("EvalsTab — list and metrics", () => {
  it("lists every case with expectation, status and last result, and marks an edited result (AC-079, AC-080)", async () => {
    setup();
    renderTab();

    const stripe = (await screen.findByText("stripe-key-leak")).closest("div")!.parentElement!;
    // A must_find case shows its expectation kind and the cited range, a draft is labelled as such.
    expect(within(stripe).getByText("Must find src/config.ts:10-12")).toBeInTheDocument();
    expect(within(stripe).getByText("Active")).toBeInTheDocument();
    // The last result is shown as text (not colour alone), and it is flagged as stale because the case changed after it.
    expect(within(stripe).getByText("Passed")).toBeInTheDocument();
    expect(within(stripe).getByText(msg.evalsTab.editedSinceLastRun)).toBeInTheDocument();

    const clean = screen.getByText("clean-refactor").closest("div")!.parentElement!;
    // A whole-diff must_not_flag case has its own expectation text; a draft that never ran says so, and is not flagged as edited.
    expect(within(clean).getByText(msg.evalsTab.expectation.must_not_flag_whole)).toBeInTheDocument();
    expect(within(clean).getByText("Draft")).toBeInTheDocument();
    expect(within(clean).getByText(msg.evalsTab.neverRun)).toBeInTheDocument();
    expect(within(clean).queryByText(msg.evalsTab.editedSinceLastRun)).not.toBeInTheDocument();
  });

  it("shows the latest run's metrics and links to the agent dashboard (AC-078, AC-139)", async () => {
    setup({
      dashboard: evalAgentDashboard({
        latest: evalRunRecord({
          recall: 0.8,
          precision: 0.9,
          citation_accuracy: 1,
          invalid_citations: 2,
          unlabelled: 5,
          cases_passed: 3,
          cases_total: 4,
        }),
      }),
    });
    renderTab();

    const cards = await screen.findByRole("region", { name: msg.metricCards.ariaLabel });
    // Recall, precision and citation accuracy are whole percents of the fixture's 0.8 / 0.9 / 1.
    expect(within(cards).getByText("80%")).toBeInTheDocument();
    expect(within(cards).getByText("90%")).toBeInTheDocument();
    expect(within(cards).getByText("100%")).toBeInTheDocument();
    // Invalid citations, unlabelled findings and passed/total cases come from the run record.
    expect(within(cards).getByText("2")).toBeInTheDocument();
    expect(within(cards).getByText("5")).toBeInTheDocument();
    expect(within(cards).getByText("3/4")).toBeInTheDocument();

    // "View full dashboard" is a link to this agent's dashboard route.
    expect(screen.getByRole("link", { name: new RegExp(msg.evalsTab.viewFullDashboard) })).toHaveAttribute(
      "href",
      "/eval/agents/agent-1",
    );
  });

  it("shows the empty state when the agent has no cases", async () => {
    setup({ cases: [], dashboard: evalAgentDashboard({ active_cases: 0, latest: null }) });
    renderTab();

    // An agent without cases is told how to get one.
    expect(await screen.findByText(msg.evalsTab.empty.title)).toBeInTheDocument();
    // With no active case a run is impossible: the button is disabled and the reason is on screen.
    await waitFor(() => expect(screen.getByRole("button", { name: msg.evalsTab.runAll })).toBeDisabled());
    expect(screen.getByText(msg.evalsTab.noActiveCases)).toBeInTheDocument();
  });

  it("shows a retryable error when the case list fails to load, then the list after a retry", async () => {
    let fail = true;
    const calls = installFetch({
      "GET /agents/agent-1/eval-cases": () => (fail ? apiError(500) : jsonResponse([STRIPE])),
      "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard()),
    });
    const user = userEvent.setup();
    renderTab();

    // A failed list is an error state with a Retry button, not a blank tab.
    expect(await screen.findByText(msg.evalsTab.loadError)).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: msg.common.retry }));

    // After the retry the case list replaces the error and the list endpoint was asked twice.
    expect(await screen.findByText("stripe-key-leak")).toBeInTheDocument();
    expect(screen.queryByText(msg.evalsTab.loadError)).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path === "/agents/agent-1/eval-cases")).toHaveLength(2);
  });
});

describe("EvalsTab — new case and run all", () => {
  it("opens an empty Case Editor from 'New eval case' (AC-020)", async () => {
    setup();
    const user = userEvent.setup();
    renderTab();
    await screen.findByText("stripe-key-leak");

    await user.click(screen.getByRole("button", { name: msg.evalsTab.newCase }));

    // A new-case editor opens as a dialog with an empty name and diff.
    const dialog = await screen.findByRole("dialog", { name: msg.caseEditor.dialogLabel });
    expect(within(dialog).getByText(msg.caseEditor.titleNew)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(msg.caseEditor.fields.name)).toHaveValue("");
    expect(within(dialog).getByLabelText(msg.caseEditor.fields.diff)).toHaveValue("");
  });

  it("starts a set run for this agent with the trials chosen in the dialog", async () => {
    const calls = setup({
      extra: { "POST /agents/agent-1/eval-runs": () => jsonResponse(evalRunRecord({ status: "running" })) },
    });
    const user = userEvent.setup();
    renderTab();
    const runAll = await screen.findByRole("button", { name: msg.evalsTab.runAll });
    await waitFor(() => expect(runAll).toBeEnabled());

    await user.click(runAll);
    const dialog = await screen.findByRole("dialog", { name: msg.runDialog.dialogLabel });
    await user.click(within(dialog).getByRole("button", { name: msg.runDialog.confirm }));

    // Confirming sends exactly one POST for this agent with the default of one trial per case.
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    expect(writes(calls)[0]).toMatchObject({ method: "POST", path: "/agents/agent-1/eval-runs", body: { trials: 1 } });
    // The dialog closes once the run is accepted.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("EvalsTab — run in progress", () => {
  const running = evalAgentDashboard({
    running: evalRunRecord({ id: "run-9", status: "running", executions_done: 3, executions_total: 12 }),
  });

  it("shows finished out of total executions and disables a second run (AC-050)", async () => {
    setup({ dashboard: running });
    renderTab();

    // Progress is announced as a progressbar with the finished executions out of the total.
    const bar = await screen.findByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuemax", "12");
    expect(within(bar).getByText("3 / 12")).toBeInTheDocument();
    // A run is already going, so "Run all evals" cannot start another one.
    expect(screen.getByRole("button", { name: msg.evalsTab.runAll })).toBeDisabled();
  });

  it("cancels the running set run with one POST to its cancel endpoint", async () => {
    const calls = setup({
      dashboard: running,
      extra: { "POST /eval-runs/run-9/cancel": () => jsonResponse(evalRunRecord({ id: "run-9", status: "cancelled" })) },
    });
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: msg.evalsTab.cancelRun }));

    // Cancel targets the run the dashboard reported as running.
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    expect(writes(calls)[0]).toMatchObject({ method: "POST", path: "/eval-runs/run-9/cancel" });
  });
});

describe("EvalsTab — CaseRow actions", () => {
  it("keeps run pending state per row: running one case does not disable another (independent state)", async () => {
    const gate = deferred<Response>();
    const calls = setup({
      extra: {
        "POST /eval-cases/case-1/run": () => gate.promise,
        "POST /eval-cases/case-2/run": () => jsonResponse(evalCaseResult({ case_id: "case-2" })),
      },
    });
    const user = userEvent.setup();
    renderTab();
    const runFirst = await screen.findByRole("button", { name: `Run case ${STRIPE.name}` });
    const runSecond = screen.getByRole("button", { name: `Run case ${CLEAN.name}` });

    await user.click(runFirst);

    // While the first run is in flight its own button is disabled so it cannot be sent twice...
    await waitFor(() => expect(runFirst).toBeDisabled());
    // ...but the other row's button is untouched.
    expect(runSecond).toBeEnabled();

    await user.click(runSecond);
    // The second row can run independently: its own POST goes out while the first is still pending.
    await waitFor(() => expect(writes(calls).map((c) => c.path)).toEqual(["/eval-cases/case-1/run", "/eval-cases/case-2/run"]));
    expect(runFirst).toBeDisabled();

    gate.resolve(jsonResponse(evalCaseResult({ case_id: "case-1" })));
    // Once the first run answers, its button is usable again.
    await waitFor(() => expect(runFirst).toBeEnabled());
  });

  it("asks window.confirm before deleting and sends no request when the user refuses (AC-032)", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const calls = setup({ extra: { "DELETE /eval-cases/case-1": () => jsonResponse({ ok: true }) } });
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: `Delete case ${STRIPE.name}` }));

    // The confirmation names the case being deleted.
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]![0]).toContain("stripe-key-leak");
    // A refusal means no DELETE (or any other write) is sent and the row stays.
    expect(writes(calls)).toHaveLength(0);
    expect(screen.getByText("stripe-key-leak")).toBeInTheDocument();
  });

  it("sends DELETE for the case once the user confirms (AC-032)", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const calls = setup({ extra: { "DELETE /eval-cases/case-1": () => jsonResponse({ ok: true }) } });
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: `Delete case ${STRIPE.name}` }));

    // Only after confirmation does exactly one DELETE for that case go out.
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    expect(writes(calls)[0]).toMatchObject({ method: "DELETE", path: "/eval-cases/case-1" });
  });

  it("opens the editor on the clicked case from the row's edit button", async () => {
    const calls = setup({
      extra: { "GET /eval-cases/case-2": () => jsonResponse(evalCase({ id: "case-2", name: "clean-refactor", status: "draft" })) },
    });
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: `Edit case ${CLEAN.name}` }));

    // The editor is opened on that case: its full record is fetched and the name field shows it.
    const dialog = await screen.findByRole("dialog", { name: msg.caseEditor.dialogLabel });
    expect(await within(dialog).findByDisplayValue("clean-refactor")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "GET" && c.path === "/eval-cases/case-2")).toBe(true);
  });
});
