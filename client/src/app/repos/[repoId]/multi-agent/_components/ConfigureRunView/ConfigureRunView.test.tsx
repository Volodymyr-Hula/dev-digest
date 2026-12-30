import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentRunEstimate, PrMeta } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { makeAgent } from "@/test/multi-agent";
import { apiError, installFetch, jsonResponse, type Handler } from "@/test/project-context";
import { ConfigureRunView } from "./ConfigureRunView";

/**
 * Configure run screen (spec: specs/multi-agent-review.md, US-02).
 * Boundaries faked: `fetch`, `next/navigation` (URL state), the repo context and the app
 * shell chrome; hooks, QueryClient and UI kit are real.
 */

// ---- URL state: a tiny store so router.replace("?pr=") re-renders the screen ----
const url = vi.hoisted(() => ({
  search: "",
  listeners: new Set<() => void>(),
  push: vi.fn(),
  replaced: [] as string[],
}));
const setSearch = (search: string) => {
  url.search = search;
  url.listeners.forEach((l) => l());
};

vi.mock("next/navigation", () => {
  const router = {
    push: url.push,
    replace: (href: string) => {
      url.replaced.push(href);
      url.search = new URL(href, "http://x").search.slice(1);
      url.listeners.forEach((l) => l());
    },
  };
  return {
    useParams: () => ({ repoId: "repo-1" }),
    useRouter: () => router,
    useSearchParams: () => {
      const search = React.useSyncExternalStore(
        (cb) => {
          url.listeners.add(cb);
          return () => url.listeners.delete(cb);
        },
        () => url.search,
      );
      return React.useMemo(() => new URLSearchParams(search), [search]);
    },
  };
});
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

const msg = testMessages.runs.configure;
const runName = (n: number) => `Run multi-agent review (${n})`;

const agent = (id: string, name: string, enabled = true) =>
  makeAgent({ id, name, enabled, description: `Looks for ${name.toLowerCase()} problems` });
const AGENTS = [
  agent("a1", "Security"),
  agent("a2", "Performance"),
  agent("a3", "Style"),
  agent("a4", "Legacy", false),
];
// Style has no past run at all.
const ESTIMATES: AgentRunEstimate[] = [
  { agent_id: "a1", avg_duration_ms: 8200, avg_cost_usd: 0.06, sample_size: 4 },
  { agent_id: "a2", avg_duration_ms: 12000, avg_cost_usd: 0.02, sample_size: 10 },
  { agent_id: "a3", avg_duration_ms: null, avg_cost_usd: null, sample_size: 0 },
  { agent_id: "a4", avg_duration_ms: 3000, avg_cost_usd: 0.01, sample_size: 2 },
];

const pull = (number: number, title: string): PrMeta => ({
  id: `pr-${number}`,
  number,
  title,
  author: "marisa.koch",
  branch: "feat/x",
  base: "main",
  head_sha: "abc1234",
  additions: 2,
  deletions: 0,
  files_count: 1,
  status: "open",
});
const PULLS = [pull(482, "Add rate limiting"), pull(483, "Fix pagination")];

function setup(routes: Record<string, Handler> = {}) {
  const calls = installFetch({
    "GET /repos/repo-1/pulls": () => jsonResponse(PULLS),
    "GET /agents": () => jsonResponse(AGENTS),
    "GET /agents/run-estimates": () => jsonResponse(ESTIMATES),
    "GET /pulls/pr-482/multi-agent": () => jsonResponse({ latest: null }),
    "GET /pulls/pr-483/multi-agent": () => jsonResponse({ latest: null }),
    "POST /pulls/pr-482/review": () =>
      jsonResponse({ pr_id: "pr-482", multi_agent_run_id: "mar-1", runs: [], reviews: [] }),
    ...routes,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <ConfigureRunView />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  const posts = () => calls.filter((c) => c.method === "POST");
  return { user, calls, posts };
}

const prSelect = () => screen.getByRole("combobox", { name: msg.prLabel });
const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(name) });
const ticks = () => screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-checked") === "true");
const totals = () => screen.getByRole("group", { name: msg.totalsLabel });
const agentsShown = () => screen.findByRole("checkbox", { name: /Security/ });

beforeEach(() => {
  url.search = "";
  url.replaced = [];
  url.push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ConfigureRunView", () => {
  it("asks for a PR first, then lists every agent with its details and ticks the enabled ones", async () => {
    const { user, posts } = setup();
    await screen.findByRole("option", { name: /Add rate limiting/ });

    // Without a PR the placeholder stands in place of the agent list (AC-013).
    expect(await screen.findByText(msg.pickPr.title)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    // Without a PR nothing can be run (AC-014).
    expect(screen.getByRole("button", { name: /run multi-agent review/i })).toBeDisabled();

    await user.selectOptions(prSelect(), "482");
    // The chosen PR is kept in the URL as ?pr=<number>.
    expect(url.replaced).toEqual(["/repos/repo-1/multi-agent?pr=482"]);
    await agentsShown();
    expect(screen.queryByText(msg.pickPr.title)).not.toBeInTheDocument();

    // Every agent has a card with a checkbox (AC-015).
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    // The card carries name, description, estimated duration and cost (AC-015).
    await waitFor(() => expect(box("Security")).toHaveAccessibleName(/8\.2s · \$0\.060/));
    expect(box("Security")).toHaveAccessibleName(/Looks for security problems/);
    expect(box("Performance")).toHaveAccessibleName(/12\.0s · \$0\.020/);
    // No past run means a dash and no invented numbers (AC-019).
    expect(box("Style")).toHaveAccessibleName(/—/);
    expect(box("Style")).not.toHaveAccessibleName(/\d+\.\ds|\$/);
    // Exactly the enabled agents are ticked (AC-016).
    expect(ticks()).toEqual([true, true, true, false]);
    // The run button counts them and is usable.
    expect(screen.getByRole("button", { name: runName(3) })).toBeEnabled();
    // Nothing is started by selecting a PR.
    expect(posts()).toHaveLength(0);
  });

  it("preselects the PR named in ?pr= and ignores a number that is not in the list", async () => {
    url.search = "pr=483";
    setup();
    await agentsShown();

    // The screen opened from a results page has that PR selected (AC-024).
    expect(prSelect()).toHaveValue("483");

    act(() => setSearch("pr=999"));
    // An unknown number selects nothing: placeholder back, run disabled (AC-013, AC-014).
    expect(await screen.findByText(msg.pickPr.title)).toBeInTheDocument();
    expect(prSelect()).toHaveValue("");
    expect(screen.getByRole("button", { name: /run multi-agent review/i })).toBeDisabled();
  });

  it("shows totals for the ticked agents and labels them partial while one has no estimate", async () => {
    url.search = "pr=482";
    const { user } = setup();
    await agentsShown();

    // Cost is the sum of the known costs, duration the longest of 8.2s and 12s (AC-020, AC-021).
    await waitFor(() => expect(totals()).toHaveTextContent("12.0s · $0.080"));
    // Style is ticked and has no estimate, so the totals are partial (AC-022).
    expect(totals()).toHaveTextContent(msg.partial);

    await user.click(box("Style"));
    // Every ticked agent has an estimate now: same numbers, no partial label (AC-022).
    expect(totals()).toHaveTextContent("12.0s · $0.080");
    expect(totals()).not.toHaveTextContent(msg.partial);

    await user.click(box("Performance"));
    // Totals follow the ticks (AC-020, AC-021).
    expect(totals()).toHaveTextContent("8.2s · $0.060");

    await user.click(screen.getByRole("button", { name: msg.clear }));
    // Nothing ticked: all unticked and the run is disabled.
    expect(ticks()).toEqual([false, false, false, false]);
    expect(screen.getByRole("button", { name: runName(0) })).toBeDisabled();
  });

  it("Select all ticks every enabled agent and leaves disabled agents as they are", async () => {
    url.search = "pr=482";
    const { user } = setup();
    await agentsShown();
    await user.click(screen.getByRole("button", { name: msg.clear }));

    await user.click(screen.getByRole("button", { name: msg.selectAll }));
    // Enabled agents are ticked, the unticked disabled one is not (AC-017).
    expect(ticks()).toEqual([true, true, true, false]);

    await user.click(box("Legacy"));
    await user.click(box("Security"));
    await user.click(screen.getByRole("button", { name: msg.selectAll }));
    // Select all does not remove a disabled agent the user ticked by hand (AC-017).
    expect(ticks()).toEqual([true, true, true, true]);
  });

  it("resets the ticks when another PR is selected", async () => {
    url.search = "pr=482";
    const { user } = setup();
    await agentsShown();
    await user.click(box("Security"));
    await user.click(box("Legacy"));
    // The edited selection is in place before the PR changes.
    expect(ticks()).toEqual([false, true, true, true]);

    await user.selectOptions(prSelect(), "483");
    // The other PR starts from the defaults (AC-016).
    expect(ticks()).toEqual([true, true, true, false]);

    await user.click(box("Performance"));
    act(() => setSearch("pr=482"));
    // Going back through the URL does not revive old ticks either (AC-016).
    expect(ticks()).toEqual([true, true, true, false]);
  });

  it("posts exactly the ticked agent ids for the selected PR and opens the results page", async () => {
    url.search = "pr=482";
    const { user, posts } = setup();
    await agentsShown();
    await user.click(box("Performance"));
    await user.click(box("Legacy"));

    await user.click(screen.getByRole("button", { name: runName(3) }));

    // An accepted run opens its results page.
    await waitFor(() => expect(url.push).toHaveBeenCalledWith("/repos/repo-1/multi-agent/mar-1"));
    // One request for the selected PR, naming the ticked agents and nothing else.
    expect(posts().map((c) => c.path)).toEqual(["/pulls/pr-482/review"]);
    expect(Object.keys(posts()[0]!.body)).toEqual(["agentIds"]);
    expect([...posts()[0]!.body.agentIds].sort()).toEqual(["a1", "a3", "a4"]);
  });

  it("keeps the PR and the ticks when the API rejects the run", async () => {
    url.search = "pr=482";
    const { user, posts } = setup({ "POST /pulls/pr-482/review": () => apiError(500) });
    await agentsShown();
    await user.click(box("Security"));

    await user.click(screen.getByRole("button", { name: runName(2) }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    // The button is usable again after the rejection.
    await waitFor(() => expect(screen.getByRole("button", { name: runName(2) })).toBeEnabled());
    // Nothing is lost and nothing navigates.
    expect(ticks()).toEqual([false, true, true, false]);
    expect(prSelect()).toHaveValue("482");
    expect(url.push).not.toHaveBeenCalled();
  });

  it("can still run when the estimates fail to load", async () => {
    url.search = "pr=482";
    const { user, calls } = setup({ "GET /agents/run-estimates": () => apiError(500) });
    await agentsShown();
    await waitFor(() => expect(calls.some((c) => c.path === "/agents/run-estimates")).toBe(true));

    // Each card shows a dash instead of an estimate (AC-019).
    for (const name of ["Security", "Performance", "Style", "Legacy"]) {
      expect(box(name)).toHaveAccessibleName(/—/);
    }
    // The totals say they are incomplete (AC-022).
    expect(totals()).toHaveTextContent(msg.partial);
    // No error screen replaces the form.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: runName(3) }));
    // The run goes through without estimates.
    await waitFor(() => expect(url.push).toHaveBeenCalledWith("/repos/repo-1/multi-agent/mar-1"));
  });

  it("links to the latest multi-agent run of the selected PR only when it has one", async () => {
    url.search = "pr=482";
    const { user, calls } = setup({
      "GET /pulls/pr-482/multi-agent": () =>
        jsonResponse({ latest: { id: "mar-9", ran_at: "2026-11-20T00:00:00Z" } }),
    });

    // The link leads to that run's results page (AC-023).
    expect(await screen.findByRole("link", { name: msg.latestRun })).toHaveAttribute(
      "href",
      "/repos/repo-1/multi-agent/mar-9",
    );

    await user.selectOptions(prSelect(), "483");
    await waitFor(() => expect(calls.some((c) => c.path === "/pulls/pr-483/multi-agent")).toBe(true));
    // A PR without a multi-agent run shows no link (AC-023).
    expect(screen.queryByRole("link", { name: msg.latestRun })).not.toBeInTheDocument();
  });

  it.each([
    { list: "PR list", route: "GET /repos/repo-1/pulls", ok: PULLS, title: msg.loadError.prs },
    { list: "agent list", route: "GET /agents", ok: AGENTS, title: msg.loadError.agents },
  ])("shows an error with a retry that refetches when the $list fails to load", async ({ route, ok, title }) => {
    url.search = "pr=482";
    let failing = true;
    const { user } = setup({ [route]: () => (failing ? apiError(500) : jsonResponse(ok)) });

    // The failure is announced and names what failed (AC-025).
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(title);

    failing = false;
    await user.click(within(alert).getByRole("button", { name: msg.loadError.retry }));
    // Retry loads the list again and the form comes back (AC-025).
    expect(await agentsShown()).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(prSelect()).toHaveValue("482");
  });
});
