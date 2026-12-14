import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlWrapper } from "@/test/intl";
import { evalAgentDashboard, evalComparison, evalRunDetail, evalRunRecord } from "@/test/evals";
import { apiError, installFetch, jsonResponse, type FetchCall } from "@/test/project-context";

/**
 * Agent eval dashboard (/eval/agents/:id). Boundaries faked: `fetch` (in-memory API; the real hooks,
 * chart, history, dialogs run), the router (a small in-memory URL: `?days=` / `?run=` live in it) and
 * the app shell chrome.
 */

const nav = vi.hoisted(() => {
  const state = { search: "", listeners: new Set<() => void>(), replaced: [] as string[] };
  return state;
});
vi.mock("next/navigation", async () => {
  const react = await import("react");
  return {
    useParams: () => ({ id: "agent-1" }),
    useRouter: () => ({
      replace: (url: string) => {
        nav.replaced.push(url);
        nav.search = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
        nav.listeners.forEach((l) => l());
      },
      push: vi.fn(),
    }),
    useSearchParams: () => {
      const search = react.useSyncExternalStore(
        (cb) => {
          nav.listeners.add(cb);
          return () => nav.listeners.delete(cb);
        },
        () => nav.search,
        () => nav.search,
      );
      return react.useMemo(() => new URLSearchParams(search), [search]);
    },
    usePathname: () => "/eval/agents/agent-1",
  };
});
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { AgentEvalDashboard } from "./AgentEvalDashboard";

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <IntlWrapper>
        <AgentEvalDashboard />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  return client;
}

const dashboardCalls = (calls: FetchCall[]) => calls.filter((c) => c.path === "/agents/agent-1/eval-dashboard");

/** Four runs: two comparable, one failed, one still running. */
const RUNS = [
  evalRunRecord({ id: "run-4", status: "running", ran_at: "2026-12-04T10:00:00.000Z", recall: null, precision: null, citation_accuracy: null }),
  evalRunRecord({ id: "run-3", status: "failed", ran_at: "2026-12-03T10:00:00.000Z" }),
  evalRunRecord({ id: "run-2", status: "partial", ran_at: "2026-12-02T10:00:00.000Z" }),
  evalRunRecord({ id: "run-1", status: "completed", ran_at: "2026-12-01T10:00:00.000Z" }),
];

beforeEach(() => {
  nav.search = "";
  nav.replaced = [];
  nav.listeners.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("AgentEvalDashboard", () => {
  it("AC-095: with no ?days= the dashboard is requested for 30 days and the period shows 30 days", async () => {
    const calls = installFetch({ "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard()) });
    renderPage();

    // The first request carries the default period.
    await screen.findByRole("heading", { name: "Security reviewer · evals" });
    expect(dashboardCalls(calls)[0]!.query.get("days")).toBe("30");
    // The period control shows it.
    expect(screen.getByRole("combobox", { name: "Period" })).toHaveValue("30");
  });

  it.each(["abc", "45", "0", "-7", "7.5", "7days", ""])("AC-095: an invalid ?days=%j falls back to 30", async (raw) => {
    nav.search = `days=${raw}`;
    const calls = installFetch({ "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard()) });
    renderPage();

    // Anything but 7, 30 or 90 is treated as the default, never forwarded to the API.
    await screen.findByRole("heading", { name: "Security reviewer · evals" });
    expect(dashboardCalls(calls).map((c) => c.query.get("days"))).toEqual(["30"]);
    expect(screen.getByRole("combobox", { name: "Period" })).toHaveValue("30");
  });

  it("AC-094: a valid ?days=90 is requested; choosing 7 days updates the URL (other params kept) and refetches for 7", async () => {
    nav.search = "days=90&run=run-1";
    const calls = installFetch({
      "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard()),
      "GET /eval-runs/run-1": () => jsonResponse(evalRunDetail()),
    });
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "Security reviewer · evals" });
    // The URL value is used as is.
    expect(dashboardCalls(calls)[0]!.query.get("days")).toBe("90");
    expect(screen.getByRole("combobox", { name: "Period" })).toHaveValue("90");

    // The run detail modal is open; close it first so the form control is reachable for the test.
    await user.click(await screen.findByRole("button", { name: "Close run details" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Period" }), "7");
    // The URL now holds the new period, and only days changed.
    expect(nav.replaced[nav.replaced.length - 1]).toBe("/eval/agents/agent-1?days=7");
    // A request for 7 days follows.
    await vi.waitFor(() => expect(dashboardCalls(calls).some((c) => c.query.get("days") === "7")).toBe(true));
  });

  it("AC-093: ?run= opens that run's detail; closing it removes only the run param", async () => {
    nav.search = "days=7&run=run-1";
    const calls = installFetch({
      "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard({ runs: RUNS })),
      "GET /eval-runs/run-1": () => jsonResponse(evalRunDetail({ id: "run-1" })),
    });
    const user = userEvent.setup();
    renderPage();

    // The modal for the run in the URL is open and loaded that run.
    const dialog = await screen.findByRole("dialog", { name: /^Run / });
    expect(within(dialog).getByRole("region", { name: "Per-case results" })).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/eval-runs/run-1")).toBe(true);

    // Closing keeps the period and drops only ?run=.
    await user.click(screen.getByRole("button", { name: "Close run details" }));
    expect(nav.replaced).toEqual(["/eval/agents/agent-1?days=7"]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("AC-093: opening a run from the history puts ?run= in the URL and keeps ?days=", async () => {
    nav.search = "days=90";
    installFetch({
      "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard({ runs: RUNS })),
      "GET /eval-runs/run-2": () => jsonResponse(evalRunDetail({ id: "run-2" })),
    });
    const user = userEvent.setup();
    renderPage();

    const history = await screen.findByRole("region", { name: "Run history" });
    const row = history.querySelector('[data-run-id="run-2"]') as HTMLElement;
    await user.click(within(row).getByRole("button", { name: /^Open run / }));

    // Both params are in the URL and the run's modal opens.
    const params = new URLSearchParams(nav.replaced[0]!.split("?")[1]);
    expect(params.get("run")).toBe("run-2");
    expect(params.get("days")).toBe("90");
    expect(await screen.findByRole("dialog", { name: /^Run / })).toBeInTheDocument();
  });

  it("AC-100/AC-101: exactly two comparable runs enable Compare; clicking it opens the comparison for those two; failed and running runs cannot be picked", async () => {
    const calls = installFetch({
      "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard({ runs: RUNS })),
      "GET /eval-runs/compare": () =>
        jsonResponse(
          evalComparison({
            base: evalRunRecord({ id: "run-1", agent_version: 2 }),
            target: evalRunRecord({ id: "run-2", agent_version: 3 }),
          }),
        ),
    });
    const user = userEvent.setup();
    renderPage();

    const history = await screen.findByRole("region", { name: "Run history" });
    const checkbox = (id: string) => within(history.querySelector(`[data-run-id="${id}"]`) as HTMLElement).getByRole("checkbox");
    const compare = within(history).getByRole("button", { name: "Compare" });

    // Failed and running runs have no usable checkbox.
    expect(checkbox("run-3")).toBeDisabled();
    expect(checkbox("run-4")).toBeDisabled();
    // One comparable run is not enough.
    expect(compare).toBeDisabled();
    await user.click(checkbox("run-1"));
    expect(compare).toBeDisabled();
    // The second comparable run enables Compare.
    await user.click(checkbox("run-2"));
    expect(compare).toBeEnabled();

    await user.click(compare);
    // The comparison dialog opens and asks the server about exactly these two runs.
    const dialog = await screen.findByRole("dialog", { name: "Compare two eval runs" });
    const cmp = calls.find((c) => c.path === "/eval-runs/compare")!;
    expect([cmp.query.get("base"), cmp.query.get("target")].sort()).toEqual(["run-1", "run-2"]);
    expect(await within(dialog).findByText("Compare runs · v2 → v3")).toBeInTheDocument();

    // Closing the comparison leaves the page and its selection as they were.
    await user.click(within(dialog).getByRole("button", { name: "Close comparison" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(checkbox("run-1")).toBeChecked();
  });

  it("AC-127: a drop alert shows a banner naming the metric, the drop and the prompt version; none without alerts", async () => {
    installFetch({
      "GET /agents/agent-1/eval-dashboard": () =>
        jsonResponse(evalAgentDashboard({ alerts: [{ metric: "recall", drop: -1.5, agent_version: 4 }] })),
    });
    const user = userEvent.setup();
    renderPage();

    // Metric, drop in points (no sign, one decimal) and prompt version.
    const banner = await screen.findByText("Recall dropped by 1.5 pt on prompt v4.");
    expect(banner.closest('[role="status"]')).not.toBeNull();
    // The banner can be dismissed.
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/dropped by/)).not.toBeInTheDocument();
  });

  it("AC-127: a dismissed banner comes back when a newer run drops again on the same prompt version", async () => {
    let latestId = "run-1";
    installFetch({
      "GET /agents/agent-1/eval-dashboard": () =>
        jsonResponse(
          evalAgentDashboard({
            latest: evalRunRecord({ id: latestId }),
            alerts: [{ metric: "recall", drop: -1.5, agent_version: 4 }],
          }),
        ),
    });
    const user = userEvent.setup();
    const client = renderPage();
    await user.click(await screen.findByRole("button", { name: "Dismiss" }));

    // Refreshing the same run keeps the banner dismissed.
    await act(() => client.invalidateQueries());
    expect(screen.queryByText(/dropped by/)).not.toBeInTheDocument();

    latestId = "run-2";
    await act(() => client.invalidateQueries());
    // A new run is a new drop, so the user sees it.
    expect(await screen.findByText("Recall dropped by 1.5 pt on prompt v4.")).toBeInTheDocument();
  });

  it("AC-127: no banner when the dashboard has no alerts", async () => {
    installFetch({ "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard({ alerts: [] })) });
    renderPage();

    await screen.findByRole("heading", { name: "Security reviewer · evals" });
    expect(screen.queryByText(/dropped by/)).not.toBeInTheDocument();
  });

  it("AC-050/AC-051: Run eval opens the dialog and starts a run with the chosen trials; while a run is going progress shows and Cancel posts the cancel", async () => {
    let running: ReturnType<typeof evalRunRecord> | null = null;
    const calls = installFetch({
      "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard({ running, runs: running ? [running] : RUNS })),
      "POST /agents/agent-1/eval-runs": () => {
        running = evalRunRecord({ id: "run-9", status: "running", executions_done: 2, executions_total: 8 });
        return jsonResponse(running);
      },
      "POST /eval-runs/run-9/cancel": () => jsonResponse(evalRunRecord({ id: "run-9", agent_id: "agent-1", status: "cancelled" })),
    });
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "Security reviewer · evals" });
    await user.click(screen.getByRole("button", { name: "Run eval" }));
    const dialog = await screen.findByRole("dialog", { name: "Run evals" });
    // 4 active cases × 2 trials = 8 executions.
    await user.click(within(dialog).getByRole("radio", { name: "2" }));
    expect(within(dialog).getByText("8 agent executions")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Start run" }));

    // One start request with the trials, and the dialog closes.
    await vi.waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ trials: 2 });
    // The refreshed dashboard shows progress as text and the start button is locked.
    const bar = await screen.findByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "2");
    expect(bar).toHaveAttribute("aria-valuemax", "8");
    expect(screen.getByRole("button", { name: "Running…" })).toBeDisabled();
    expect(screen.queryByRole("dialog", { name: "Run evals" })).not.toBeInTheDocument();

    // Cancel posts to the running run's cancel endpoint.
    await user.click(screen.getByRole("button", { name: "Cancel run" }));
    await vi.waitFor(() => expect(calls.some((c) => c.path === "/eval-runs/run-9/cancel")).toBe(true));
  });

  it("AC-048: an agent without active cases cannot start a run and links to its cases", async () => {
    installFetch({
      "GET /agents/agent-1/eval-dashboard": () => jsonResponse(evalAgentDashboard({ active_cases: 0, latest: null, trend: [], runs: [] })),
    });
    renderPage();

    // The explanation and the link to the Evals tab are shown; Run eval is disabled.
    expect(await screen.findByText("This agent has no active eval cases.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Manage eval cases" })).toHaveAttribute("href", "/agents/agent-1?tab=evals");
    expect(screen.getByRole("button", { name: "Run eval" })).toBeDisabled();
    // The empty history and chart say so too.
    expect(screen.getByText("No runs in this period.")).toBeInTheDocument();
    expect(screen.getByText("No completed runs in this period.")).toBeInTheDocument();
  });

  it("AC-138: a failed first load shows an inline error with Retry that loads the page", async () => {
    let fail = true;
    installFetch({
      "GET /agents/agent-1/eval-dashboard": () => (fail ? apiError(500) : jsonResponse(evalAgentDashboard())),
    });
    const user = userEvent.setup();
    renderPage();

    // Inline error, no sections.
    expect(await screen.findByText("Could not load eval data.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Run history" })).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    // After Retry the page renders and the error is gone.
    expect(await screen.findByRole("region", { name: "Run history" })).toBeInTheDocument();
    expect(screen.queryByText("Could not load eval data.")).not.toBeInTheDocument();
  });

  it("NFR-03: a failed background poll keeps the page data; a later successful poll updates it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
    const replies: Array<() => Response> = [
      () => jsonResponse(evalAgentDashboard({ active_cases: 4 })),
      () => apiError(500),
      () => jsonResponse(evalAgentDashboard({ active_cases: 7 })),
    ];
    let n = 0;
    installFetch({ "GET /agents/agent-1/eval-dashboard": () => replies[Math.min(n++, replies.length - 1)]!() });
    renderPage();
    const settle = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    await settle(50);
    // First load.
    expect(screen.getByText("4 active cases")).toBeInTheDocument();
    // The poll fails: the data stays and no error state is shown.
    await settle(4000);
    expect(screen.getByText("4 active cases")).toBeInTheDocument();
    expect(screen.queryByText("Could not load eval data.")).not.toBeInTheDocument();
    // The next poll succeeds and updates the page.
    await settle(4000);
    expect(screen.getByText("7 active cases")).toBeInTheDocument();
  });
});
