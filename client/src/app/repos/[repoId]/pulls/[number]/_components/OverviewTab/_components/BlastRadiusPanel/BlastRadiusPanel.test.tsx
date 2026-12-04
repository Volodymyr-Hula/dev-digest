import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BlastRadius } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { makeBlast, makeCaller, makeImpact } from "@/test/blast";
import { BlastRadiusPanel } from "./BlastRadiusPanel";
import { countsOf, sortDownstream } from "./helpers";

const PR_ID = "pr-1";
const REPO_ID = "repo-1";
const msg = testMessages.blast;

interface Call {
  method: string;
  path: string;
}

/** In-memory stand-in for the blast + resync endpoints; `fetch` is the only boundary mocked. */
function installApi(opts: { blast: BlastRadius | (() => Response | BlastRadius) }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      const method = init?.method ?? "GET";
      calls.push({ method, path });
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

      if (method === "GET" && path === `/pulls/${PR_ID}/blast`) {
        const out = typeof opts.blast === "function" ? opts.blast() : opts.blast;
        return out instanceof Response ? out : json(out);
      }
      if (method === "POST" && path === `/repos/${REPO_ID}/resync`) return json({ status: "started" }, 202);
      if (method === "GET" && path === `/repos/${REPO_ID}/index-state`) {
        return json({ status: "partial", filesIndexed: 1, filesSkipped: 0, lastIndexedSha: "s1", updatedAt: "2026-11-30T00:00:00Z" });
      }
      return json({ error: { code: "not_found", message: `${method} ${path}` } }, 404);
    }),
  );
  return calls;
}

function renderPanel(props: Partial<React.ComponentProps<typeof BlastRadiusPanel>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <BlastRadiusPanel prId={PR_ID} repoId={REPO_ID} repoFullName="acme/payments-api" headSha="abc123" {...props} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("BlastRadiusPanel", () => {
  it("shows the summary counts straight from the response (FR-028) and the callers as links (FR-029/030)", async () => {
    // counts deliberately differ from the tree's own totals: the row must show the server's numbers.
    installApi({
      blast: makeBlast({
        downstream: [makeImpact({ endpoints_affected: ["POST /login"], crons_affected: ["job:reindex"] })],
        counts: { symbols: 3, callers: 7, endpoints: 2, crons: 1 },
      }),
    });
    renderPanel();

    // each stat is a list item whose own text is its label; the number sits in a child span
    expect(await screen.findByText(msg.stat.symbols)).toHaveTextContent(`3${msg.stat.symbols}`);
    expect(screen.getByText(msg.stat.callers)).toHaveTextContent(`7${msg.stat.callers}`);
    expect(screen.getByText(msg.stat.endpoints)).toHaveTextContent(`2${msg.stat.endpoints}`);
    expect(screen.getByText(msg.stat.crons)).toHaveTextContent(`1${msg.stat.crons}`);
    expect(screen.getByRole("region", { name: msg.title })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "src/auth/session.ts:42" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/blob/abc123/src/auth/session.ts#L42",
    );
    expect(screen.getByText("POST /login")).toBeInTheDocument();
    expect(screen.getByText("job:reindex")).toBeInTheDocument();
    for (const text of Object.values(msg.degraded)) expect(screen.queryByText(text)).toBeNull();
    expect(screen.queryByRole("button", { name: msg.resync })).toBeNull();
  });

  it("derives the counts from the tree when an older server omits `counts`", async () => {
    installApi({
      blast: makeBlast({
        downstream: [
          makeImpact({
            symbol: "a",
            file: "src/a.ts",
            callers: [makeCaller({ name: "x", file: "src/x.ts" }), makeCaller({ name: "y", file: "src/y.ts" })],
            endpoints_affected: ["GET /a", "GET /b"],
          }),
          makeImpact({ symbol: "b", file: "src/b.ts", callers: [makeCaller({ name: "z", file: "src/z.ts" })], endpoints_affected: ["GET /a"] }),
        ],
        counts: undefined,
      }),
    });
    renderPanel();

    expect(await screen.findByText(msg.stat.symbols)).toHaveTextContent(`2${msg.stat.symbols}`);
    expect(screen.getByText(msg.stat.callers)).toHaveTextContent(`3${msg.stat.callers}`);
    // "GET /a" is reached by both symbols: counted once.
    expect(screen.getByText(msg.stat.endpoints)).toHaveTextContent(`2${msg.stat.endpoints}`);
    expect(screen.getByText(msg.stat.crons)).toHaveTextContent(`0${msg.stat.crons}`);
  });

  it("lists symbols sorted by rank (highest first), then by name", async () => {
    installApi({
      blast: makeBlast({
        downstream: [
          makeImpact({ symbol: "lowRank", file: "src/l.ts", rank: 0.1 }),
          makeImpact({ symbol: "zeta", file: "src/z.ts", rank: 0.9 }),
          makeImpact({ symbol: "alpha", file: "src/a.ts", rank: 0.9 }),
        ],
      }),
    });
    renderPanel();

    const toggles = await screen.findAllByRole("button", { name: /^Collapse / });
    expect(toggles.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Collapse alpha",
      "Collapse zeta",
      "Collapse lowRank",
    ]);
  });

  it("shows the empty state when no symbol has callers and the index is not degraded (FR-033)", async () => {
    installApi({
      blast: makeBlast({
        downstream: [makeImpact({ callers: [] })],
        counts: { symbols: 2, callers: 0, endpoints: 0, crons: 0 },
      }),
    });
    renderPanel();

    expect(await screen.findByText("2 changed symbol(s), no downstream callers found.")).toBeInTheDocument();
    expect(screen.queryByText(msg.stat.symbols)).toBeNull();
    expect(screen.queryByTestId("blast-tree")).toBeNull();
  });

  it("with 0 callers but degraded, shows the badge instead of the empty state (FR-033/034)", async () => {
    installApi({
      blast: makeBlast({
        downstream: [],
        counts: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
        degraded: true,
        reason: "no_data",
      }),
    });
    renderPanel();

    expect(await screen.findByText(msg.degraded.no_data)).toBeInTheDocument();
    expect(screen.queryByText(/no downstream callers found/)).toBeNull();
    expect(screen.getByRole("button", { name: msg.resync })).toBeInTheDocument();
  });

  it("shows the degraded badge above the data; flag_off has no resync button (SC-008)", async () => {
    installApi({ blast: makeBlast({ degraded: true, reason: "flag_off" }) });
    renderPanel();

    expect(await screen.findByText(msg.degraded.flag_off)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: msg.resync })).toBeNull();
    // Data is still rendered next to the badge.
    expect(screen.getByRole("link", { name: "src/auth/session.ts:42" })).toBeInTheDocument();
  });

  it("index_partial shows the badge and resync; clicking resync POSTs and starts polling the index state", async () => {
    const user = userEvent.setup();
    const calls = installApi({ blast: makeBlast({ degraded: true, reason: "index_partial" }) });
    renderPanel();

    expect(await screen.findByText(msg.degraded.index_partial)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: msg.resync }));

    await waitFor(() =>
      expect(calls.filter((c) => c.method === "POST")).toEqual([{ method: "POST", path: `/repos/${REPO_ID}/resync` }]),
    );
    // The button shows the busy label while the panel watches the index.
    expect(await screen.findByRole("button", { name: msg.resyncing })).toBeInTheDocument();
  });

  it("shows the loading skeleton first", () => {
    installApi({ blast: () => new Promise<never>(() => {}) as unknown as Response });
    renderPanel();
    expect(screen.getByRole("status", { name: msg.loading })).toBeInTheDocument();
  });

  it("shows an error with a retry button that refetches and recovers", async () => {
    const user = userEvent.setup();
    let attempt = 0;
    const calls = installApi({
      blast: () => {
        attempt += 1;
        return attempt === 1
          ? new Response(JSON.stringify({ error: { code: "internal_error", message: "boom" } }), { status: 500 })
          : makeBlast({ counts: { symbols: 1, callers: 1, endpoints: 0, crons: 0 } });
      },
    });
    renderPanel();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(msg.error);
    expect(screen.queryByText(msg.stat.symbols)).toBeNull();

    await user.click(within(alert).getByRole("button", { name: msg.retry }));

    expect(await screen.findByText(msg.stat.symbols)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(calls.filter((c) => c.path === `/pulls/${PR_ID}/blast`)).toHaveLength(2);
  });

  it("switches between the Tree and Graph views with the toggle (FR-038)", async () => {
    const user = userEvent.setup();
    installApi({ blast: makeBlast({ downstream: [makeImpact({ endpoints_affected: ["POST /login"] })] }) });
    renderPanel();

    // Tree is the default view.
    expect(await screen.findByTestId("blast-tree")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: msg.graph.ariaLabel })).toBeNull();
    const tree = screen.getByRole("button", { name: msg.view.tree });
    const graph = screen.getByRole("button", { name: msg.view.graph });
    expect(tree).toHaveAttribute("aria-pressed", "true");
    expect(graph).toHaveAttribute("aria-pressed", "false");

    await user.click(graph);
    expect(screen.queryByTestId("blast-tree")).toBeNull();
    expect(screen.getByRole("img", { name: msg.graph.ariaLabel })).toBeInTheDocument();
    expect(screen.getByTestId("blast-graph-legend")).toHaveTextContent(msg.graph.legend.endpoint);
    expect(screen.getByRole("button", { name: msg.view.graph })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: msg.view.tree }));
    expect(await screen.findByTestId("blast-tree")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: msg.graph.ariaLabel })).toBeNull();
  });

  it("passes limits.max_callers_per_symbol to the tree's top-N hint (FR-040)", async () => {
    installApi({
      blast: makeBlast({
        downstream: [makeImpact({ callers_truncated: true })],
        limits: { max_callers_per_symbol: 13, bfs_depth: 2 },
      }),
    });
    renderPanel();
    expect(await screen.findByText("Top 13 callers shown")).toBeInTheDocument();
  });

  it("renders nothing without a PR id", () => {
    installApi({ blast: makeBlast() });
    renderPanel({ prId: null });
    expect(screen.queryByRole("region", { name: msg.title })).toBeNull();
  });
});

describe("sortDownstream / countsOf", () => {
  it("sortDownstream orders by rank desc then name and does not mutate its input", () => {
    const input = [
      makeImpact({ symbol: "b", rank: 1 }),
      makeImpact({ symbol: "a", rank: 1 }),
      makeImpact({ symbol: "c", rank: undefined }),
      makeImpact({ symbol: "d", rank: 2 }),
    ];
    const snapshot = input.map((i) => i.symbol);
    expect(sortDownstream(input).map((i) => i.symbol)).toEqual(["d", "a", "b", "c"]);
    expect(input.map((i) => i.symbol)).toEqual(snapshot);
  });

  it("countsOf prefers the server counts", () => {
    const data = makeBlast({ counts: { symbols: 9, callers: 8, endpoints: 7, crons: 6 } });
    expect(countsOf(data)).toEqual({ symbols: 9, callers: 8, endpoints: 7, crons: 6 });
  });
});
