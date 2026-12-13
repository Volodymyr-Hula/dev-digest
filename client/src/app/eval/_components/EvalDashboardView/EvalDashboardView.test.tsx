import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalAgentRow } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { evalDashboard, evalRunRecord } from "@/test/evals";
import { apiError, installFetch, jsonResponse, type FetchCall } from "@/test/project-context";

/**
 * Eval Dashboard (/eval). Boundaries faked: `fetch` (in-memory API; the real hooks, dialog and tables
 * run), `next/navigation` (router) and the app shell chrome.
 */

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  usePathname: () => "/eval",
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { EvalDashboardView } from "./EvalDashboardView";

function agentRow(o: Partial<EvalAgentRow> & Pick<EvalAgentRow, "agent_id" | "name">): EvalAgentRow {
  return {
    model: `model-of-${o.agent_id}`,
    enabled: true,
    active_cases: 4,
    running: false,
    latest: null,
    recall_series: [],
    ...o,
  };
}

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <IntlWrapper>
        <EvalDashboardView />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

const posts = (calls: FetchCall[]) => calls.filter((c) => c.method === "POST");
const rowOf = (el: HTMLElement) => el.closest("tr") as HTMLElement;

beforeEach(() => {
  nav.push.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("EvalDashboardView", () => {
  it("AC-131/AC-132/AC-133/AC-134: lists every agent with its latest run, 'No runs yet' for an agent without one, the recent runs, and opens an agent on click", async () => {
    const latest = evalRunRecord({
      id: "run-a",
      agent_id: "a",
      agent_name: "Security reviewer",
      agent_version: 6,
      cases_passed: 3,
      cases_total: 4,
      recall: 0.75,
      precision: null,
      citation_accuracy: 1,
    });
    installFetch({
      "GET /eval-dashboard": () =>
        jsonResponse(
          evalDashboard({
            agents: [
              agentRow({ agent_id: "a", name: "Security reviewer", latest, recall_series: [0.5, 0.6, 0.75] }),
              agentRow({ agent_id: "b", name: "Style reviewer", latest: null }),
              agentRow({ agent_id: "c", name: "Legacy reviewer", enabled: false, latest: null }),
            ],
            recent_runs: [latest, evalRunRecord({ id: "run-z", agent_id: "b", agent_name: "Style reviewer", status: "partial", recall: 0.4 })],
          }),
        ),
    });
    const user = userEvent.setup();
    renderView();

    const link = await screen.findByRole("link", { name: "Open eval dashboard of Security reviewer" });
    const rowA = rowOf(link);
    // The agent's row shows model, prompt version, passed/total, and the three metrics (a missing one as a dash).
    const cellsA = within(rowA).getAllByRole("cell").map((c) => c.textContent);
    expect(cellsA[1]).toBe("model-of-a");
    expect(cellsA[2]).toBe("v6");
    expect(cellsA[4]).toBe("3/4");
    expect(cellsA.slice(5, 8)).toEqual(["75%", "—", "100%"]);
    // The recall sparkline is present with the run count.
    expect(within(rowA).getByRole("img", { name: "Recall of the last 3 runs" })).toBeInTheDocument();

    // An agent without a completed or partial run says so in its own row; the others do not.
    const rowB = rowOf(screen.getByRole("link", { name: "Open eval dashboard of Style reviewer" }));
    expect(within(rowB).getByText("No runs yet")).toBeInTheDocument();
    expect(within(rowA).queryByText("No runs yet")).not.toBeInTheDocument();
    // A disabled agent is still listed, marked as such.
    const rowC = rowOf(screen.getByRole("link", { name: "Open eval dashboard of Legacy reviewer" }));
    expect(within(rowC).getByText("disabled")).toBeInTheDocument();

    // Recent runs show status as text next to agent, versions and metrics.
    const recent = screen.getAllByRole("table")[1]!;
    const partialRow = rowOf(within(recent).getByText("Partial"));
    expect(within(partialRow).getByText("Style reviewer")).toBeInTheDocument();
    expect(within(partialRow).getByText("40%")).toBeInTheDocument();
    expect(within(recent).getByRole("columnheader", { name: "Dataset" })).toBeInTheDocument();

    // AC-134: a click on the row (not only on the name link) opens that agent's dashboard.
    await user.click(within(rowA).getByText("model-of-a"));
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith("/eval/agents/a");
    // A click on a recent run opens that run on its agent's page.
    await user.click(within(partialRow).getByText("40%"));
    expect(nav.push).toHaveBeenLastCalledWith("/eval/agents/b?run=run-z");
  });

  it("AC-133: 20 recent runs from the server are all listed", async () => {
    const runs = Array.from({ length: 20 }, (_, i) => evalRunRecord({ id: `r${i}`, agent_name: `Agent ${i}` }));
    installFetch({ "GET /eval-dashboard": () => jsonResponse(evalDashboard({ recent_runs: runs })) });
    renderView();

    // Table of recent runs: header + 20 body rows.
    await screen.findByRole("link", { name: "Open eval dashboard of Security reviewer" });
    const recent = screen.getAllByRole("table")[1]!;
    expect(within(recent).getAllByRole("row")).toHaveLength(21);
  });

  it("AC-135/AC-136/AC-137: 'Run all agents' confirms the eligible agents, trials and execution total, starts only those, and names an agent that failed to start with the reason", async () => {
    const agents = [
      agentRow({ agent_id: "ok1", name: "Alpha", active_cases: 3 }),
      agentRow({ agent_id: "ok2", name: "Beta", active_cases: 2 }),
      agentRow({ agent_id: "off", name: "Disabled one", enabled: false, active_cases: 5 }),
      agentRow({ agent_id: "empty", name: "No cases one", active_cases: 0 }),
      agentRow({ agent_id: "busy", name: "Busy one", active_cases: 5, running: true }),
    ];
    const calls = installFetch({
      "GET /eval-dashboard": () => jsonResponse(evalDashboard({ agents, recent_runs: [] })),
      "POST /agents/ok1/eval-runs": () => jsonResponse(evalRunRecord({ id: "new-1", agent_id: "ok1", status: "running" })),
      "POST /agents/ok2/eval-runs": () =>
        jsonResponse({ error: { code: "conflict", message: "A run is already in progress" } }, 409),
    });
    const user = userEvent.setup();
    renderView();

    await screen.findByRole("link", { name: "Open eval dashboard of Alpha" });
    await user.click(screen.getByRole("button", { name: "Run all agents" }));

    // The confirmation lists only the eligible agents, with their active cases.
    const dialog = await screen.findByRole("dialog", { name: "Run evals" });
    expect(within(dialog).getByText("Run evals for all agents")).toBeInTheDocument();
    const listed = within(dialog).getAllByRole("listitem").map((li) => li.textContent);
    expect(listed).toEqual(["Alpha3 active cases", "Beta2 active cases"]);
    // 1 trial: (3 + 2) cases × 1 = 5 executions.
    expect(within(dialog).getByText("5 agent executions")).toBeInTheDocument();
    // Choosing 3 trials triples the total: 15.
    await user.click(within(dialog).getByRole("radio", { name: "3" }));
    expect(within(dialog).getByText("15 agent executions")).toBeInTheDocument();
    // Nothing was started before the user confirmed.
    expect(posts(calls)).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "Start runs" }));

    // Only the two eligible agents are started, each with the chosen trials; the other three get no request.
    const alert = await screen.findByRole("alert");
    expect(posts(calls).map((c) => c.path).sort()).toEqual(["/agents/ok1/eval-runs", "/agents/ok2/eval-runs"]);
    expect(posts(calls).every((c) => c.body.trials === 3)).toBe(true);
    // The failed agent is named with the server's reason; the agent that started is not in the list.
    expect(within(alert).getByText("Some runs did not start")).toBeInTheDocument();
    expect(within(alert).getByText("Beta: A run is already in progress")).toBeInTheDocument();
    expect(within(alert).queryByText(/Alpha/)).not.toBeInTheDocument();
    // The dialog closed after the attempt.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("AC-136: with no eligible agent (disabled, no cases or running) Run all agents is disabled and says why", async () => {
    installFetch({
      "GET /eval-dashboard": () =>
        jsonResponse(
          evalDashboard({
            agents: [
              agentRow({ agent_id: "off", name: "Off", enabled: false }),
              agentRow({ agent_id: "none", name: "None", active_cases: 0 }),
              agentRow({ agent_id: "busy", name: "Busy", running: true }),
            ],
          }),
        ),
    });
    renderView();

    await screen.findByRole("link", { name: "Open eval dashboard of Off" });
    // The button is disabled and linked to the explanation.
    const button = screen.getByRole("button", { name: "Run all agents" });
    expect(button).toBeDisabled();
    const hint = screen.getByText(/No agent can run now/);
    expect(button).toHaveAccessibleDescription(hint.textContent!);
  });

  it("AC-132/AC-138: a workspace without agents or runs shows empty messages; a failed load shows an inline error with Retry", async () => {
    let fail = true;
    installFetch({
      "GET /eval-dashboard": () => (fail ? apiError(500) : jsonResponse(evalDashboard({ agents: [], recent_runs: [] }))),
    });
    const user = userEvent.setup();
    renderView();

    // The failed first load: inline error, no tables, Run all disabled.
    expect(await screen.findByText("Could not load the eval dashboard.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all agents" })).toBeDisabled();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));

    // After Retry: both empty states, and the error is gone.
    expect(await screen.findByText("There are no agents yet.")).toBeInTheDocument();
    expect(screen.getByText("No runs yet.")).toBeInTheDocument();
    expect(screen.queryByText("Could not load the eval dashboard.")).not.toBeInTheDocument();
  });

  it("NFR-03: a failed background poll keeps the data on screen, and the next successful poll updates it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
    const replies: Array<() => Response> = [
      () => jsonResponse(evalDashboard({ agents: [agentRow({ agent_id: "a", name: "Alpha" })], recent_runs: [] })),
      () => apiError(503),
      () => jsonResponse(evalDashboard({ agents: [agentRow({ agent_id: "a", name: "Alpha" }), agentRow({ agent_id: "b", name: "Beta" })], recent_runs: [] })),
    ];
    let n = 0;
    const calls = installFetch({ "GET /eval-dashboard": () => replies[Math.min(n++, replies.length - 1)]!() });
    renderView();
    const settle = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    await settle(50);
    // First load shows Alpha.
    expect(screen.getByRole("link", { name: "Open eval dashboard of Alpha" })).toBeInTheDocument();

    // The next poll (within 5 s) fails: Alpha stays, no error state replaces the table.
    await settle(4000);
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Open eval dashboard of Alpha" })).toBeInTheDocument();
    expect(screen.queryByText("Could not load the eval dashboard.")).not.toBeInTheDocument();

    // The poll after that succeeds and the new agent appears without a reload.
    await settle(4000);
    expect(screen.getByRole("link", { name: "Open eval dashboard of Beta" })).toBeInTheDocument();
  });
});
