import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MultiAgentRun, Repo, RunTrace } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { finding, makeColumn, makeConflict, makeRun, makeTake } from "@/test/multi-agent";
import { mockScrollIntoView, type ScrollMock } from "@/test/scroll";
import { Providers } from "@/lib/providers";

/**
 * Multi-agent results page (spec: specs/multi-agent-review.md, US-04…US-06).
 * Boundaries faked: `fetch` (in-memory API), `EventSource` (counting fake) and `next/navigation`
 * (a stateful URL, so `router.replace` re-renders with the new search params). The app shell,
 * providers, hooks and children are the real ones.
 */

const url = { search: "", listeners: new Set<() => void>() };
const setSearch = (search: string) => {
  url.search = search;
  url.listeners.forEach((l) => l());
};
const router = {
  replace: (href: string) => setSearch(new URL(href, "http://x").search.slice(1)),
  push: (href: string) => setSearch(new URL(href, "http://x").search.slice(1)),
  back: () => {},
  refresh: () => {},
  prefetch: () => {},
};

vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "repo-1", runId: "run-1" }),
  usePathname: () => "/repos/repo-1/multi-agent/run-1",
  useRouter: () => router,
  useSearchParams: () => {
    const search = React.useSyncExternalStore(
      (cb) => {
        url.listeners.add(cb);
        return () => url.listeners.delete(cb);
      },
      () => url.search,
      () => url.search,
    );
    return React.useMemo(() => new URLSearchParams(search), [search]);
  },
}));

import { MultiAgentRunView } from "./MultiAgentRunView";

class FakeEventSource {
  static all: FakeEventSource[] = [];
  static peak = 0;
  static open = () => FakeEventSource.all.filter((s) => !s.closed);
  closed = false;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.all.push(this);
    FakeEventSource.peak = Math.max(FakeEventSource.peak, FakeEventSource.open().length);
  }
  addEventListener() {}
  close() {
    this.closed = true;
  }
}

const REPO: Repo = {
  id: "repo-1",
  workspace_id: "ws",
  owner: "acme",
  name: "payments-api",
  full_name: "acme/payments-api",
  default_branch: "main",
  clone_path: null,
  last_polled_at: null,
  created_by: null,
};

const trace = (agent: string): RunTrace => ({
  config: { agent, version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, cost_usd: 0.06, findings: 1, grounding: "1/1 passed" },
  prompt_assembly: { system: "You are a reviewer.", skills: null, memory: null, specs: null, user: "Review PR #482" },
  tool_calls: [],
  raw_output: "{}",
  memory_pulled: [],
  specs_read: [],
  skills_used: [],
  log: [],
});

const secret = finding({
  id: "f-secret",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded secret",
  rationale: "The key is committed to the repository.",
});
const naming = finding({
  id: "f-naming",
  severity: "SUGGESTION",
  category: "style",
  title: "Unclear name",
  start_line: 40,
  end_line: 40,
  rationale: "The variable name says nothing.",
});
const timeout = finding({
  id: "f-timeout",
  severity: "WARNING",
  title: "Missing timeout",
  rationale: "The request can hang forever.",
});

const SECURITY = makeColumn({ run_id: "r-sec", agent_name: "Security", score: 40, findings: [secret, naming] });
const PERF = makeColumn({ run_id: "r-perf", agent_name: "Performance", score: 90, findings: [timeout] });

const doneRun = (): MultiAgentRun =>
  makeRun({
    columns: [SECURITY, PERF],
    conflicts: [
      makeConflict({
        title: "Hardcoded secret",
        takes: [makeTake(SECURITY, "CRITICAL", ["f-secret"]), makeTake(PERF, "WARNING", ["f-timeout"])],
      }),
    ],
  });

const api = {
  run: doneRun(),
  /** When set, GET /multi-agent-runs/:id answers with this status. */
  failWith: null as number | null,
  requests: [] as string[],
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const fetchFake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = new URL(String(input)).pathname;
  api.requests.push(`${init?.method ?? "GET"} ${path}`);
  if (path === "/repos") return json([REPO]);
  if (path === "/repos/repo-1/pulls") return json([]);
  if (path === "/multi-agent-runs/run-1") {
    if (api.failWith) return json({ error: { code: "x", message: "Request failed" } }, api.failWith);
    return json(api.run);
  }
  const traced = /^\/runs\/([^/]+)\/trace$/.exec(path);
  const column = traced && api.run.columns.find((c) => c.run_id === traced[1]);
  if (column?.status === "done") return json(trace(column.agent_name));
  return json({ error: { code: "not_found", message: "Not found" } }, 404);
});

const runGets = () => api.requests.filter((r) => r === "GET /multi-agent-runs/run-1").length;

let scroll: ScrollMock;

beforeEach(() => {
  url.search = "";
  api.run = doneRun();
  api.failWith = null;
  api.requests = [];
  FakeEventSource.all = [];
  FakeEventSource.peak = 0;
  vi.stubGlobal("fetch", fetchFake);
  vi.stubGlobal("EventSource", FakeEventSource);
  scroll = mockScrollIntoView();
});

afterEach(() => {
  cleanup();
  scroll.restore();
  url.listeners.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderView(search = "") {
  url.search = search;
  return render(
    <IntlWrapper>
      <Providers>
        <MultiAgentRunView />
      </Providers>
    </IntlWrapper>,
  );
}

const params = () => new URLSearchParams(url.search);
const column = (agent: string, status = "done") => screen.getByRole("region", { name: `${agent} — ${status}` });
const disagreement = () => screen.getByRole("region", { name: "Where agents disagree" });
const viewButton = (name: "Columns" | "Tabs") =>
  within(screen.getByRole("group", { name: "View" })).getByRole("button", { name });
const tab = (agent: string) => screen.getByRole("tab", { name: new RegExp(`^${agent}`) });

describe("MultiAgentRunView", () => {
  it("shows the run in columns, links back to Configure run and keeps the chosen view in the URL", async () => {
    const consoleError = vi.spyOn(console, "error");
    const user = userEvent.setup();
    renderView();

    // One column per agent run, by default in the Columns view (AC-039).
    expect(await screen.findByRole("region", { name: "Security — done" })).toBeInTheDocument();
    // The second agent has its own column.
    expect(column("Performance")).toBeInTheDocument();
    // "Columns" is announced as the pressed view and there are no tabs yet.
    expect(viewButton("Columns")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    // The disagreement block is part of the Columns view (AC-070).
    expect(disagreement()).toBeInTheDocument();
    // "Configure run" opens the Configure screen with this run's PR selected (AC-024).
    expect(screen.getByRole("link", { name: "Configure run" })).toHaveAttribute(
      "href",
      "/repos/repo-1/multi-agent?pr=482",
    );
    // No live stream is open while no trace drawer is open (NFR-01).
    expect(FakeEventSource.all).toHaveLength(0);

    await user.click(viewButton("Tabs"));

    // The chosen view is stored in the URL, so a link opens the same view (AC-049).
    expect(params().get("view")).toBe("tabs");
    // The Tabs view has one tab per agent run (AC-050).
    const tabs = within(screen.getByRole("tablist", { name: "Agents of this run" })).getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    // The disagreement block is part of the Tabs view too (AC-070).
    expect(disagreement()).toBeInTheDocument();
    // The columns are replaced by the tabs.
    expect(screen.queryByRole("region", { name: "Security — done" })).not.toBeInTheDocument();

    await user.click(viewButton("Columns"));

    // Switching back is stored as well (AC-049).
    expect(params().get("view")).toBe("columns");
    // The columns are back.
    expect(column("Security")).toBeInTheDocument();
    // The whole page renders without React warnings or missing translations (NFR-05).
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("opens a column finding expanded in the Tabs view with every finding action", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(
      await screen.findByRole("button", { name: "Open Suggestion finding: Unclear name" }),
    );

    // The click lands in the Tabs view on that agent and finding (AC-059).
    expect(params().get("view")).toBe("tabs");
    expect(params().get("agent")).toBe("r-sec");
    expect(params().get("finding")).toBe("f-naming");
    // That agent's tab is the selected one.
    expect(tab("Security")).toHaveAttribute("aria-selected", "true");
    const findings = screen.getByRole("region", { name: "Findings" });
    // The activated finding is expanded: its rationale is visible (AC-059, AC-053).
    expect(within(findings).getByText("The variable name says nothing.")).toBeInTheDocument();
    // Only the activated finding is expanded.
    expect(within(findings).queryByText("The key is committed to the repository.")).not.toBeInTheDocument();
    // The expanded finding offers Accept, Dismiss (labelled "Reject"), Learn and eval case (AC-054).
    for (const name of ["Accept", "Reject", "Learn", testMessages.eval.findingCase.create]) {
      expect(within(findings).getByRole("button", { name })).toBeInTheDocument();
    }
    // The activated finding is brought into view.
    expect(scroll.scrolled.at(-1)).toHaveTextContent("Unclear name");
  });

  it("opens a finding from the disagreement block, also a second time after it was collapsed", async () => {
    const user = userEvent.setup();
    renderView("view=tabs&agent=r-sec");
    await screen.findByRole("tablist");
    const open = () => within(disagreement()).getByRole("button", { name: "Open finding: Missing timeout" });

    await user.click(open());

    // The block's finding belongs to the other agent: its tab and finding are now in the URL.
    expect(params().get("agent")).toBe("r-perf");
    expect(params().get("finding")).toBe("f-timeout");
    const findings = screen.getByRole("region", { name: "Findings" });
    // The finding is shown expanded.
    expect(within(findings).getByRole("button", { name: "Accept" })).toBeInTheDocument();

    await user.click(within(findings).getByText("Missing timeout"));
    // Clicking its header collapses it.
    expect(within(findings).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();

    await user.click(open());
    // Activating it again opens it expanded again (AC-059).
    expect(
      within(screen.getByRole("region", { name: "Findings" })).getByRole("button", { name: "Accept" }),
    ).toBeInTheDocument();
  });

  it("restores the view and the agent from the URL on a fresh load", async () => {
    renderView("view=tabs&agent=r-perf");

    // A reloaded or shared link opens the same view and agent (AC-038, AC-049, EC-11).
    expect(await screen.findByRole("tab", { name: /^Performance/ })).toHaveAttribute("aria-selected", "true");
    // The Tabs button is the pressed one.
    expect(viewButton("Tabs")).toHaveAttribute("aria-pressed", "true");
    // The selected agent's findings are listed.
    expect(within(screen.getByRole("region", { name: "Findings" })).getByText("Missing timeout")).toBeInTheDocument();
  });

  it("opens the trace drawer of a finished agent without a live stream and closes it with Escape", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(await screen.findByRole("button", { name: "View trace of Performance" }));

    // The drawer is stored in the URL with that agent run (AC-043).
    expect(params().get("trace")).toBe("r-perf");
    const drawer = screen.getByRole("dialog");
    // It is the drawer of the chosen agent run.
    expect(within(drawer).getByText("Agent run · Performance")).toBeInTheDocument();
    // It shows that run's persisted trace with the grounding summary (AC-045).
    expect(await within(drawer).findByText("1/1 passed")).toBeInTheDocument();
    // A finished run opens no live stream (NFR-01).
    expect(FakeEventSource.all).toHaveLength(0);

    await user.keyboard("{Escape}");

    // Escape closes the drawer (NFR-04) and drops it from the URL.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(params().has("trace")).toBe(false);
  });

  it.each(["running", "queued"] as const)(
    "streams the live log of a %s agent, with at most one stream open",
    async (status) => {
      api.run = makeRun({
        columns: [
          makeColumn({ run_id: "r-sec", agent_name: "Security", status: "running" }),
          makeColumn({ run_id: "r-perf", agent_name: "Performance", status }),
        ],
      });
      const user = userEvent.setup();
      renderView();

      await screen.findByRole("button", { name: "View trace of Performance" });
      // Two unfinished columns open no stream by themselves (NFR-01).
      expect(FakeEventSource.all).toHaveLength(0);

      await user.click(screen.getByRole("button", { name: "View trace of Performance" }));

      // Exactly one stream, for the traced run (AC-044, NFR-01).
      expect(FakeEventSource.open().map((s) => new URL(s.url).pathname)).toEqual(["/runs/r-perf/events"]);
      act(() => {
        FakeEventSource.open()[0]!.onmessage?.(
          new MessageEvent("message", {
            data: JSON.stringify({ runId: "r-perf", seq: 1, kind: "info", msg: "Reading the diff", t: "00.10" }),
          }),
        );
      });
      // A streamed line appears in the drawer's live log (AC-044).
      expect(within(screen.getByRole("dialog")).getByText("Reading the diff")).toBeInTheDocument();

      await user.keyboard("{Escape}");
      // Closing the drawer closes its stream.
      expect(FakeEventSource.open()).toHaveLength(0);
      // The page never held two streams at once (NFR-01).
      expect(FakeEventSource.peak).toBe(1);
    },
  );

  it("shows a new status and result within 3 s without a reload, then stops asking", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T10:00:00Z"));
    api.run = makeRun({ columns: [makeColumn({ run_id: "r-sec", agent_name: "Security", status: "running" })] });
    renderView();
    await act(() => vi.advanceTimersByTimeAsync(100));
    // The run starts as running.
    expect(column("Security", "running")).toBeInTheDocument();

    api.run = makeRun({ columns: [SECURITY] });
    await act(() => vi.advanceTimersByTimeAsync(3000));

    // The stored status shows within 3 s (AC-041).
    expect(column("Security")).toBeInTheDocument();
    // So does the stored result.
    expect(screen.getByRole("button", { name: "Open Critical finding: Hardcoded secret" })).toBeInTheDocument();

    const settled = runGets();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    // With nothing queued or running the page stops updating (AC-041, EC-10).
    expect(runGets()).toBe(settled);
  });

  it("shows every failure reason and no comparison when all agents failed", async () => {
    api.run = makeRun({
      total_cost_usd: null,
      columns: [
        makeColumn({ run_id: "r-sec", agent_name: "Security", status: "failed", error: "401 invalid API key" }),
        makeColumn({ run_id: "r-perf", agent_name: "Performance", status: "failed", error: "Diff load failed" }),
      ],
    });
    renderView();

    await screen.findByRole("region", { name: "Security — failed" });
    // Each failed column states its own reason (AC-042, EC-04).
    expect(within(column("Security", "failed")).getByText("401 invalid API key")).toBeInTheDocument();
    expect(within(column("Performance", "failed")).getByText("Diff load failed")).toBeInTheDocument();
    // With no completed agent the block says a comparison is impossible (AC-071, EC-04).
    expect(
      within(disagreement()).getByText("At least two completed agents are needed for a comparison."),
    ).toBeInTheDocument();
  });

  it.each([404, 422])("shows a not-found state with a link to Configure run on %i", async (status) => {
    api.failWith = status;
    renderView();

    // An unknown run is reported as not found (AC-047); the retry delay of the client is 1 s.
    expect(await screen.findByText("Run not found", undefined, { timeout: 3000 })).toBeInTheDocument();
    // The way out is Configure run of the same repo.
    expect(screen.getByRole("link", { name: "Configure run" })).toHaveAttribute("href", "/repos/repo-1/multi-agent");
    // It is not presented as a load error to retry.
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("shows a load error on a server failure and loads the run on Retry", async () => {
    api.failWith = 500;
    const user = userEvent.setup();
    renderView();

    // A server error is an alert with its own title, not a "not found"; the client retries once first.
    await waitFor(
      () => expect(screen.getAllByRole("alert").some((a) => a.textContent?.includes("Couldn’t load this run"))).toBe(true),
      { timeout: 3000 },
    );
    // A server error is not reported as a missing run.
    expect(screen.queryByText("Run not found")).not.toBeInTheDocument();

    api.failWith = null;
    await user.click(screen.getByRole("button", { name: "Retry" }));

    // Retry reads the run again and shows it.
    expect(await screen.findByRole("region", { name: "Security — done" })).toBeInTheDocument();
  });
});
