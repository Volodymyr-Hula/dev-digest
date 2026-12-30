import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, CiInstallation, CiRun, CiSyncResult } from "@devdigest/shared";
import { useAgent } from "@/lib/hooks/agents";
import { IntlWrapper } from "@/test/intl";
import { bodyRows, cellsByHeader, ciAgent, ciInstallation, ciRun } from "@/test/ci-fixtures";
import { apiError, installFetch, jsonResponse, type FetchCall } from "@/test/project-context";
import { CiTab } from "./CiTab";

/** Agent CI tab. Only `fetch` is faked: an in-memory API behind the real hooks. */

interface Api {
  agent: Agent;
  installations: CiInstallation[];
  runs: CiRun[];
  sync: () => Response;
}

const synced = (over: Partial<CiSyncResult> = {}) => jsonResponse({ runs_stored: 0, failed: [], ...over });

function installApi(initial: Partial<Api> = {}) {
  const api: Api = { agent: ciAgent(), installations: [], runs: [], sync: () => synced(), ...initial };
  const calls = installFetch({
    "GET /agents/a1": () => jsonResponse(api.agent),
    "PUT /agents/a1": ({ body }) => {
      api.agent = { ...api.agent, ...body };
      return jsonResponse(api.agent);
    },
    "GET /agents/a1/ci-installations": () => jsonResponse(api.installations),
    "GET /ci-runs": ({ query }) =>
      jsonResponse(api.runs.filter((r) => r.ci_installation_id === query.get("installation_id"))),
    "POST /ci-runs/sync": () => api.sync(),
    "GET /repos": () => jsonResponse([]),
    "GET /settings/secrets-status": () => jsonResponse({ github: true }),
  });
  return { api, calls };
}

/** The agent comes from the same query the agent page (and so the Config tab) reads. */
function TabForAgent() {
  const { data } = useAgent("a1");
  return data ? <CiTab agent={data} /> : null;
}

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <IntlWrapper>
        <TabForAgent />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  return { client, view };
}

const syncs = (calls: FetchCall[]) => calls.filter((c) => c.method === "POST" && c.path === "/ci-runs/sync");
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const itemOf = (repo: string) => screen.getByText(repo).closest("li") as HTMLElement;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CiTab", () => {
  it("AC-001: with an installation, the header Add to CI and Add repository each open the wizard at the Target step", async () => {
    installApi({ installations: [ciInstallation({ id: "i1", repo: "acme/api" })] });
    const user = userEvent.setup();
    renderTab();
    await screen.findByText("acme/api");

    for (const name of ["Add to CI", "Add repository"]) {
      await user.click(screen.getByRole("button", { name }));
      // The export wizard opens on its first step.
      const dialog = await screen.findByRole("dialog", { name: "Export to CI" });
      expect(within(dialog).getByText("Step 1 of 4: Target"), name).toBeInTheDocument();
      // Closing it returns to the tab, so the next button is tried from a clean state.
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    }
  });

  it("AC-090/AC-095/NFR-06: lists each installation with target, state, versions and last run, and marks only the changed one Outdated", async () => {
    installApi({
      installations: [
        ciInstallation({
          id: "i1",
          repo: "acme/api",
          agent_version: 4,
          workflow_version: 2,
          outdated: true,
          last_run: { status: "failed", ran_at: new Date(Date.now() - 2 * 3_600_000).toISOString() },
        }),
        ciInstallation({ id: "i2", repo: "acme/web", state: "pending", agent_version: 3 }),
      ],
    });
    renderTab();
    await screen.findByText("acme/api");
    const api = within(itemOf("acme/api"));
    const web = within(itemOf("acme/web"));

    // Target, state and both versions, as words.
    expect(api.getByText("GitHub Actions")).toBeInTheDocument();
    expect(api.getByText("Active")).toBeInTheDocument();
    expect(api.getByText("exported v4")).toBeInTheDocument();
    expect(api.getByText("workflow v2")).toBeInTheDocument();
    // Last run: its status and when it ran.
    expect(api.getByText("Failed")).toBeInTheDocument();
    expect(api.getByText("2 hours ago")).toBeInTheDocument();
    // Only the installation whose bundle differs is marked.
    expect(api.getByText("Outdated")).toBeInTheDocument();
    expect(web.queryByText("Outdated")).not.toBeInTheDocument();
    // The other one is pending and has never run.
    expect(web.getByText("Pending")).toBeInTheDocument();
    expect(web.getByText("exported v3")).toBeInTheDocument();
    expect(web.getByText("workflow v1")).toBeInTheDocument();
    expect(web.getByText("No runs yet")).toBeInTheDocument();
  });

  it("AC-091: counts active repositories only; pending installations are not counted", async () => {
    installApi({
      installations: [
        ciInstallation({ id: "i1", repo: "acme/api" }),
        ciInstallation({ id: "i2", repo: "acme/web", state: "pending" }),
        ciInstallation({ id: "i3", repo: "acme/infra" }),
      ],
    });
    renderTab();

    // Three installations, two active.
    expect(await screen.findByText("Active in 2 repos")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "CI deployment" })).toBeInTheDocument();
  });

  it("AC-091: shows zero while every installation is pending", async () => {
    installApi({ installations: [ciInstallation({ id: "i1", repo: "acme/api", state: "pending" })] });
    renderTab();

    // A pending export is not "active".
    expect(await screen.findByText("Active in 0 repos")).toBeInTheDocument();
  });

  it("AC-092: expanding an installation loads and shows its runs, and collapsing hides them", async () => {
    const { calls } = installApi({
      installations: [
        ciInstallation({ id: "i1", repo: "acme/api" }),
        ciInstallation({ id: "i2", repo: "acme/web" }),
      ],
      runs: [
        ciRun({ id: "r1", ci_installation_id: "i1", pr_number: 11 }),
        ciRun({ id: "r2", ci_installation_id: "i2", pr_number: 22, repo: "acme/web" }),
      ],
    });
    const user = userEvent.setup();
    renderTab();

    // No runs are requested before anything is expanded.
    const toggle = await screen.findByRole("button", { name: "Show the runs of acme/api" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(calls.filter((c) => c.method === "GET" && c.path === "/ci-runs")).toHaveLength(0);

    await user.click(toggle);
    const table = await screen.findByRole("table", { name: "CI runs" });
    // Only this installation's run, with the values of the CI Runs page.
    expect(bodyRows(table)).toHaveLength(1);
    const cells = cellsByHeader(table, bodyRows(table)[0]!);
    expect(cells["Time"]).toHaveTextContent("2026");
    expect(cells["Pull request"]).toHaveTextContent("#11");
    expect(cells["Commit"]!.textContent).toBe("0123456");
    expect(cells["Status"]).toHaveTextContent("Succeeded");
    expect(cells["Verdict"]).toHaveTextContent("Approved");
    expect(cells["Findings"]).toHaveTextContent("1 critical");
    expect(cells["Cost"]!.textContent).toBe("$0.250");
    expect(cells["Duration"]!.textContent).toBe("1m 15s");
    expect(within(cells["Job"]!).getByRole("link")).toHaveAttribute(
      "href",
      "https://github.com/acme/api/actions/runs/1/job/2",
    );

    // Collapsing removes them.
    await user.click(screen.getByRole("button", { name: "Hide the runs of acme/api" }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("AC-092: an installation without runs says so, and a failed load is not shown as 'no runs'", async () => {
    let fail = false;
    installFetch({
      "GET /agents/a1": () => jsonResponse(ciAgent()),
      "GET /agents/a1/ci-installations": () =>
        jsonResponse([
          ciInstallation({ id: "i1", repo: "acme/api", last_run: { status: "succeeded", ran_at: null } }),
          ciInstallation({ id: "i2", repo: "acme/web", last_run: { status: "succeeded", ran_at: null } }),
        ]),
      "GET /ci-runs": () => (fail ? apiError() : jsonResponse([])),
      "POST /ci-runs/sync": () => synced(),
    });
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: "Show the runs of acme/api" }));
    // Empty result.
    expect(await within(itemOf("acme/api")).findByText("No runs yet")).toBeInTheDocument();

    fail = true;
    await user.click(screen.getByRole("button", { name: "Show the runs of acme/web" }));
    // Failed load: an error, not the empty wording.
    expect(await within(itemOf("acme/web")).findByRole("alert")).toHaveTextContent("Could not load the runs.");
    expect(within(itemOf("acme/web")).queryByText("No runs yet")).not.toBeInTheDocument();
  });

  it("AC-093/AC-094: offers never, critical, warning and any, and stores the choice as the agent's gate setting", async () => {
    const { calls } = installApi({
      agent: ciAgent({ ci_fail_on: "critical" }),
      installations: [ciInstallation({ id: "i1", repo: "acme/api" })],
    });
    const user = userEvent.setup();
    const { client } = renderTab();

    const select = await screen.findByRole("combobox", { name: "Fail CI on" });
    // Exactly the four values, with the stored one selected.
    expect(within(select).getAllByRole("option").map((o) => (o as HTMLOptionElement).value)).toEqual([
      "never",
      "critical",
      "warning",
      "any",
    ]);
    expect(select).toHaveValue("critical");

    await user.selectOptions(select, "warning");

    // One update of the agent, carrying only the gate setting.
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.path).toBe("/agents/a1");
    expect(put.body).toEqual({ ci_fail_on: "warning" });
    // The agent query the Config tab reads now holds the new value, and the tab shows it.
    await waitFor(() => expect(client.getQueryData<Agent>(["agent", "a1"])?.ci_fail_on).toBe("warning"));
    expect(screen.getByRole("combobox", { name: "Fail CI on" })).toHaveValue("warning");
  });

  it("AC-099: with no installation it shows the empty state, whose Add to CI opens the export wizard", async () => {
    installApi();
    const user = userEvent.setup();
    renderTab();

    // Empty state; there is nothing to update yet.
    expect(await screen.findByText("Not deployed to CI yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update CI config" })).not.toBeInTheDocument();
    // The gate setting is still shown.
    expect(screen.getByRole("combobox", { name: "Fail CI on" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add to CI" }));
    expect(await screen.findByRole("dialog", { name: "Export to CI" })).toBeInTheDocument();
  });

  it("AC-099: a failed installations request is an error with Retry, not the empty state", async () => {
    let fail = true;
    installFetch({
      "GET /agents/a1": () => jsonResponse(ciAgent()),
      "GET /agents/a1/ci-installations": () =>
        fail ? apiError() : jsonResponse([ciInstallation({ id: "i1", repo: "acme/api" })]),
      "POST /ci-runs/sync": () => synced(),
    });
    const user = userEvent.setup();
    renderTab();

    // It does not claim the agent is not deployed.
    expect(await screen.findByText("Could not load the CI installations")).toBeInTheDocument();
    expect(screen.queryByText("Not deployed to CI yet")).not.toBeInTheDocument();

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("acme/api")).toBeInTheDocument();
  });

  it("AC-096: Update CI config opens the list of installations with the outdated one preselected", async () => {
    installApi({
      installations: [
        ciInstallation({ id: "i1", repo: "acme/api", outdated: true }),
        ciInstallation({ id: "i2", repo: "acme/web" }),
      ],
    });
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: "Update CI config" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Update CI config" }));
    // Every installation is listed; only the outdated one is checked.
    expect(dialog.getByRole("checkbox", { name: "acme/api" })).toBeChecked();
    expect(dialog.getByRole("checkbox", { name: "acme/web" })).not.toBeChecked();
  });

  it("AC-100: syncs on open and every 60 seconds, refreshes the installations after it, and stops when closed", async () => {
    vi.useFakeTimers();
    const { api, calls } = installApi({
      installations: [ciInstallation({ id: "i1", repo: "acme/api", state: "pending" })],
    });
    const { view } = renderTab();
    await advance(50);

    // One sync on open.
    expect(syncs(calls)).toHaveLength(1);
    expect(screen.getByText("Active in 0 repos")).toBeInTheDocument();

    await advance(59_000);
    expect(syncs(calls)).toHaveLength(1);

    // The sync at 60 s finds the manifest; the tab shows the new state.
    api.installations = [ciInstallation({ id: "i1", repo: "acme/api", state: "active" })];
    await advance(1_100);
    expect(syncs(calls)).toHaveLength(2);
    expect(screen.getByText("Active in 1 repo")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();

    view.unmount();
    await advance(180_000);
    expect(syncs(calls)).toHaveLength(2);
  });

  it("AC-100: a failed sync names the repositories and keeps the installations listed", async () => {
    installApi({
      installations: [ciInstallation({ id: "i1", repo: "acme/api" })],
      sync: () => synced({ failed: [{ repo: "acme/web", reason: "rate limited" }] }),
    });
    renderTab();

    // The failed repository and reason; the stored installation stays.
    expect(await screen.findByRole("alert")).toHaveTextContent("acme/web: rate limited");
    expect(await screen.findByText("acme/api")).toBeInTheDocument();
  });

  it("AC-088: only an https://github.com setup PR URL becomes a link", async () => {
    installApi({
      installations: [
        ciInstallation({ id: "i1", repo: "acme/api", pr_url: "https://github.com/acme/api/pull/4" }),
        ciInstallation({ id: "i2", repo: "acme/js", pr_url: "javascript:alert(1)" }),
        ciInstallation({ id: "i3", repo: "acme/http", pr_url: "http://github.com/acme/http/pull/1" }),
        ciInstallation({ id: "i4", repo: "acme/evil", pr_url: "https://github.com.evil.example/pull/1" }),
      ],
    });
    renderTab();

    const link = await screen.findByRole("link", { name: "Setup PR" });
    // The one real link, opened in a new tab.
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/pull/4");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });
});
