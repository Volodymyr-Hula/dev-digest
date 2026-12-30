import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CiRun, CiSyncResult } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { bodyRows, cellsByHeader, ciAgent, ciRun } from "@/test/ci-fixtures";
import { apiError, installFetch, jsonResponse, type FetchCall } from "@/test/project-context";

/**
 * CI Runs page. Boundaries faked: `fetch` (an in-memory API; the real hooks, filters and table run)
 * and the app shell chrome.
 */
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { CiRunsView } from "./CiRunsView";

/** A stored run plus its age, which the fake API uses for the period filter. */
type Stored = CiRun & { ageDays: number };
const stored = (ageDays: number, over: Partial<CiRun> & Pick<CiRun, "id">): Stored => ({ ...ciRun(over), ageDays });

interface Api {
  runs: Stored[];
  sync: () => Response;
}

const synced = (over: Partial<CiSyncResult> = {}) => jsonResponse({ runs_stored: 0, failed: [], ...over });

function installApi(initial: Partial<Api> = {}) {
  const api: Api = { runs: [], sync: () => synced(), ...initial };
  const calls = installFetch({
    "GET /ci-runs": ({ query }) => {
      const days = query.get("days");
      return jsonResponse(
        api.runs.filter(
          (r) =>
            (!days || r.ageDays <= Number(days)) &&
            (!query.get("agent_id") || r.agent_id === query.get("agent_id")) &&
            (!query.get("repo") || r.repo === query.get("repo")) &&
            (!query.get("status") || r.status === query.get("status")),
        ),
      );
    },
    "POST /ci-runs/sync": () => api.sync(),
    "GET /agents": () =>
      jsonResponse([ciAgent({ id: "a1", name: "Security reviewer" }), ciAgent({ id: "a2", name: "Style reviewer" })]),
    "GET /repos": () =>
      jsonResponse([
        { id: "repo-1", full_name: "acme/api" },
        { id: "repo-2", full_name: "acme/web" },
      ]),
  });
  return { api, calls };
}

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <IntlWrapper>
        <CiRunsView />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

const syncs = (calls: FetchCall[]) => calls.filter((c) => c.method === "POST" && c.path === "/ci-runs/sync");
const lastRunsQuery = (calls: FetchCall[]) =>
  Object.fromEntries(calls.filter((c) => c.path === "/ci-runs").at(-1)!.query);
/** The pull request numbers shown, in order; `[]` when there is no table. */
function shownPrs(): string[] {
  const table = screen.queryByRole("table", { name: "CI runs" });
  return table ? bodyRows(table).map((row) => cellsByHeader(table, row)["Pull request"]!.textContent!) : [];
}
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CiRunsView", () => {
  it("AC-083: each filter, alone and together, shows only the matching runs", async () => {
    const { calls } = installApi({
      runs: [
        stored(1, { id: "r1", pr_number: 1 }),
        stored(2, { id: "r2", pr_number: 2, agent_id: "a2", agent: "Style reviewer" }),
        stored(3, { id: "r3", pr_number: 3, repo: "acme/web" }),
        stored(4, { id: "r4", pr_number: 4, status: "failed" }),
        stored(20, { id: "r5", pr_number: 5 }),
        stored(200, { id: "r6", pr_number: 6 }),
      ],
    });
    const user = userEvent.setup();
    renderView();
    const select = (label: string, value: string) => user.selectOptions(screen.getByLabelText(label), value);
    const expectShown = (prs: string[]) => waitFor(() => expect(shownPrs()).toEqual(prs));

    // The default period is the last 7 days.
    await expectShown(["#1", "#2", "#3", "#4"]);
    expect(lastRunsQuery(calls)).toEqual({ days: "7" });

    // A longer period adds the older run; "all time" adds the oldest.
    await select("Period", "Last 30 days");
    await expectShown(["#1", "#2", "#3", "#4", "#5"]);
    await select("Period", "All time");
    await expectShown(["#1", "#2", "#3", "#4", "#5", "#6"]);
    expect(lastRunsQuery(calls)).toEqual({});

    // Agent, repository and status each narrow the list.
    await screen.findByRole("option", { name: "Style reviewer" });
    await select("Agent", "Style reviewer");
    await expectShown(["#2"]);
    expect(lastRunsQuery(calls)).toEqual({ agent_id: "a2" });
    await select("Agent", "All agents");

    await screen.findByRole("option", { name: "acme/web" });
    await select("Repository", "acme/web");
    await expectShown(["#3"]);
    expect(lastRunsQuery(calls)).toEqual({ repo: "acme/web" });
    await select("Repository", "All repos");

    await select("Status", "Failed");
    await expectShown(["#4"]);
    expect(lastRunsQuery(calls)).toEqual({ status: "failed" });

    // Filters combine; a combination nothing matches is not the "nothing stored" state.
    await select("Repository", "acme/web");
    expect(await screen.findByText("No runs match these filters")).toBeInTheDocument();
    expect(shownPrs()).toEqual([]);
    expect(screen.queryByText("No CI runs yet")).not.toBeInTheDocument();
  });

  it("AC-087: with nothing stored it shows the empty state that links to the agents, and no table", async () => {
    const { calls } = installApi();
    renderView();

    // The empty state and its link to the agents.
    expect(await screen.findByText("No CI runs yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to agents" })).toHaveAttribute("href", "/agents");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    // It was decided on an unfiltered request, not on the 7-day view.
    expect(calls.some((c) => c.method === "GET" && c.path === "/ci-runs" && [...c.query].length === 0)).toBe(true);
  });

  it("AC-087: runs older than the period are not 'nothing stored', and clearing the filters shows them", async () => {
    installApi({ runs: [stored(40, { id: "old", pr_number: 9 })] });
    const user = userEvent.setup();
    renderView();

    // Nothing in the last 7 days, but a run is stored.
    expect(await screen.findByText("No runs match these filters")).toBeInTheDocument();
    expect(screen.queryByText("No CI runs yet")).not.toBeInTheDocument();

    // "Clear filters" reveals it.
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(shownPrs()).toEqual(["#9"]));
  });

  it("AC-087: a failed load is an error with Retry, not the empty state", async () => {
    let fail = true;
    installFetch({
      "GET /ci-runs": () => (fail ? apiError() : jsonResponse([ciRun({ id: "r", pr_number: 1 })])),
      "POST /ci-runs/sync": () => synced(),
      "GET /agents": () => jsonResponse([]),
      "GET /repos": () => jsonResponse([]),
    });
    const user = userEvent.setup();
    renderView();

    // The failure is named and nothing claims that no run exists.
    expect(await screen.findByText("Could not load CI runs")).toBeInTheDocument();
    expect(screen.queryByText("No CI runs yet")).not.toBeInTheDocument();

    // Retry loads the runs.
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(shownPrs()).toEqual(["#1"]));
  });

  it("AC-084: syncs on open and every 60 seconds, shows what each sync stored, and stops when the page is left", async () => {
    vi.useFakeTimers();
    const { api, calls } = installApi({ runs: [stored(1, { id: "r1", pr_number: 1 })] });
    const view = renderView();
    await advance(50);

    // One sync on open.
    expect(syncs(calls)).toHaveLength(1);
    expect(shownPrs()).toEqual(["#1"]);

    // Nothing more just before the minute is over.
    await advance(59_000);
    expect(syncs(calls)).toHaveLength(1);

    // The second sync at 60 s; the run it stored appears.
    api.runs = [stored(0, { id: "r2", pr_number: 2 }), ...api.runs];
    await advance(1_100);
    expect(syncs(calls)).toHaveLength(2);
    expect(shownPrs()).toEqual(["#2", "#1"]);

    // And it keeps going.
    await advance(60_000);
    expect(syncs(calls)).toHaveLength(3);

    // Leaving the page ends the interval.
    view.unmount();
    await advance(180_000);
    expect(syncs(calls)).toHaveLength(3);
  });

  it("AC-084: does not sync while the browser tab is hidden", async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const { calls } = installApi();
    renderView();
    await advance(50);
    expect(syncs(calls)).toHaveLength(1);

    // Hidden: three intervals pass with no request.
    visibility.mockReturnValue("hidden");
    await advance(180_000);
    expect(syncs(calls)).toHaveLength(1);

    // Visible again: the interval resumes.
    visibility.mockReturnValue("visible");
    await advance(60_000);
    expect(syncs(calls)).toHaveLength(2);
  });

  it("AC-085: Refresh requests a sync at once and shows the runs it stored", async () => {
    vi.useFakeTimers();
    const { api, calls } = installApi({ runs: [stored(1, { id: "r1", pr_number: 1 })] });
    renderView();
    await advance(50);
    expect(syncs(calls)).toHaveLength(1);

    api.runs = [stored(0, { id: "r2", pr_number: 2 }), ...api.runs];
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Refresh" })));
    await advance(50);

    // A second sync long before the 60 s interval, and the new run is listed.
    expect(syncs(calls)).toHaveLength(2);
    expect(shownPrs()).toEqual(["#2", "#1"]);
  });

  it("AC-086: keeps the stored runs and names the failed repositories; a later clean sync removes the message", async () => {
    const { api } = installApi({
      runs: [stored(1, { id: "r1", pr_number: 1 })],
      sync: () =>
        synced({
          failed: [
            { repo: "acme/web", reason: "rate limited" },
            { repo: "acme/infra", reason: "not found" },
          ],
        }),
    });
    const user = userEvent.setup();
    renderView();

    // Both repositories are named with their reason, next to the stored run.
    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent("acme/web: rate limited");
    expect(banner).toHaveTextContent("acme/infra: not found");
    await waitFor(() => expect(shownPrs()).toEqual(["#1"]));

    // The next sync succeeds, so the message goes.
    api.sync = () => synced();
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(shownPrs()).toEqual(["#1"]);
  });

  it("AC-086: keeps the stored runs and says so when the whole sync request fails", async () => {
    installApi({ runs: [stored(1, { id: "r1", pr_number: 1 })], sync: () => apiError() });
    renderView();

    // The banner appears and the stored run stays.
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not refresh from GitHub");
    await waitFor(() => expect(shownPrs()).toEqual(["#1"]));
  });
});
