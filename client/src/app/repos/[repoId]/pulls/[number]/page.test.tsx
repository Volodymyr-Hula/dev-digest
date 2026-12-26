import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord, PrDetail, PrMeta, Repo, ReviewRecord, SmartDiff } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { finding } from "@/test/findings";
import { briefResponse, makeBrief, makeFocus, makeRisk } from "@/test/brief";
import { mockScrollIntoView, type ScrollMock } from "@/test/scroll";
import { RepoProvider } from "@/lib/repo-context";

/**
 * PR detail page — a finished review run refreshes the Files changed tab without a reload
 * (spec: specs/smart-diff.md FR-033). Boundaries faked: `fetch` (in-memory API), `EventSource`
 * (the run's SSE stream), `next/navigation` (URL state) and the app shell chrome.
 * The QueryClient uses the production `staleTime` (30s): without an explicit invalidation the
 * smart-diff data would be served from cache after the run.
 */

// ---- URL state: a tiny store so tab clicks (router.replace) re-render the page ----
const url = { search: "tab=diff", replaced: [] as string[], listeners: new Set<() => void>() };
const setSearch = (search: string) => {
  url.search = search;
  url.listeners.forEach((l) => l());
};

vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "repo-1", number: "482" }),
  usePathname: () => "/repos/repo-1/pulls/482",
  useRouter: () => ({
    replace: (href: string) => {
      url.replaced.push(href);
      setSearch(new URL(href, "http://x").search.slice(1));
    },
  }),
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

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// ---- the run's SSE stream: the page only cares that it closes ----
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener() {}
  close() {}
}

import PRDetailPage from "./page";

const PR_ID = "pr-482";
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
const META: PrMeta = {
  id: PR_ID,
  number: 482,
  title: "Add rate limiting",
  author: "marisa.koch",
  branch: "feat/rl",
  base: "main",
  head_sha: "abc1234",
  additions: 2,
  deletions: 0,
  files_count: 1,
  status: "open",
};
const DETAIL: PrDetail = {
  ...META,
  body: "body",
  files: [
    {
      path: "src/config.ts",
      additions: 2,
      deletions: 0,
      patch: "@@ -9,2 +9,4 @@\n export const config = {\n   port: 3000,\n+  // limiter\n+  stripeKey: 'sk_live_x',",
    },
  ],
  commits: [],
};
const SMART_DIFF: SmartDiff = {
  groups: [
    { role: "core", files: [{ path: "src/config.ts", additions: 2, deletions: 0, finding_lines: [] }] },
    { role: "tests", files: [] },
    { role: "wiring", files: [] },
    { role: "docs", files: [] },
    { role: "boilerplate", files: [] },
  ],
  split_suggestion: { too_big: false, total_lines: 2, proposed_splits: [] },
};
const FINDINGS: FindingRecord[] = [
  finding({ id: "f-crit", severity: "CRITICAL", title: "Hardcoded Stripe secret key", file: "src/config.ts", start_line: 12, end_line: 12 }),
];
const REVIEW: ReviewRecord = {
  id: "rev-1",
  pr_id: PR_ID,
  agent_id: "agent-1",
  run_id: "run-1",
  kind: "review",
  verdict: "request_changes",
  summary: "s",
  score: 61,
  model: "m",
  created_at: "2026-11-20T10:00:00Z",
  findings: FINDINGS,
};

// A stored brief: a focus item on a changed file (line 12), one on a file outside the PR, a risk with refs.
const BRIEF = makeBrief({
  summary: "Adds rate limiting.",
  risks: {
    risks: [
      makeRisk({
        title: "Config exposes a key",
        file_refs: ["src/config.ts:11-12", "src/config.ts", "lib/not-in-pr.ts:3"],
      }),
    ],
  },
  review_focus: [
    makeFocus({ file: "src/config.ts", line: 12, reason: "hardcoded key lands here" }),
    makeFocus({ file: "lib/caller-only.ts", line: 4, reason: "caller of a changed symbol" }),
  ],
});

function installApi() {
  const state = {
    reviews: [] as ReviewRecord[],
    active: [{ run_id: "run-1", agent_id: "agent-1", agent_name: "Security", ran_at: null }] as unknown[],
    calls: [] as string[],
    brief: briefResponse(BRIEF),
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      const method = init?.method ?? "GET";
      state.calls.push(`${method} ${path}`);
      if (path === "/repos") return json([REPO]);
      if (path === "/repos/repo-1/pulls") return json([META]);
      if (path === `/pulls/${PR_ID}`) return json(DETAIL);
      if (path === `/pulls/${PR_ID}/brief`) return json(state.brief);
      if (path === `/pulls/${PR_ID}/intent`) return json({ intent: null });
      if (path === `/pulls/${PR_ID}/blast`) return json({ changed_symbols: [], downstream: [], summary: "" });
      if (path === `/pulls/${PR_ID}/prior-prs`) return json({ history: [] });
      if (path === `/pulls/${PR_ID}/reviews`) return json(state.reviews);
      if (path === `/pulls/${PR_ID}/runs/active`) return json(state.active);
      if (path === `/pulls/${PR_ID}/runs`) return json([]);
      if (path === `/pulls/${PR_ID}/comments`) return json([]);
      if (path === `/pulls/${PR_ID}/smart-diff`) return json(SMART_DIFF);
      if (path === "/agents") return json([]);
      return json({ error: { code: "not_found", message: `${method} ${path}` } }, 404);
    }),
  );
  return state;
}

const count = (calls: string[], entry: string) => calls.filter((c) => c === entry).length;

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <RepoProvider>
          <PRDetailPage />
        </RepoProvider>
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  url.search = "tab=diff";
  url.replaced = [];
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PR detail page — a finished run updates the Files changed tab (FR-033)", () => {
  it("after the run's stream closes, the smart diff and reviews are refetched and the counter, dot and card appear without a reload", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPage();

    // Before the run: Files changed is in the not-reviewed state.
    expect(await screen.findByTestId("smart-diff-groups")).toBeInTheDocument();
    expect(screen.getByText("Review not run yet — run a review to see findings in the diff")).toBeInTheDocument();
    expect(screen.queryByTestId("group-finding-count")).not.toBeInTheDocument();
    expect(screen.queryByTestId("file-finding-dot")).not.toBeInTheDocument();
    expect(count(api.calls, `GET /pulls/${PR_ID}/smart-diff`)).toBe(1);
    const reviewReadsBefore = count(api.calls, `GET /pulls/${PR_ID}/reviews`);

    // Go to the run's tab: the live stream opens.
    await user.click(screen.getByRole("button", { name: /Agent runs/ }));
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));

    // The run finishes server-side: its review is stored, no run is active any more; the stream closes.
    api.reviews = [REVIEW];
    api.active = [];
    act(() => FakeEventSource.instances[0]!.onerror?.());

    await waitFor(() => expect(count(api.calls, `GET /pulls/${PR_ID}/reviews`)).toBeGreaterThan(reviewReadsBefore));

    // Back on Files changed, with no reload.
    await user.click(screen.getByRole("button", { name: /Files changed/ }));
    const counter = await screen.findByTestId("group-finding-count");
    expect(counter).toHaveTextContent("● 1");
    expect(screen.getByTestId("file-finding-dot")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
    expect(screen.queryByText("Review not run yet — run a review to see findings in the diff")).not.toBeInTheDocument();
    // The smart diff itself was invalidated, not served from the 30s cache.
    await waitFor(() => expect(count(api.calls, `GET /pulls/${PR_ID}/smart-diff`)).toBeGreaterThanOrEqual(2));
  });

  it("a run that finishes while Files changed is open (no stream) shows its findings without a reload", async () => {
    const api = installApi();
    renderPage();
    expect(await screen.findByTestId("smart-diff-groups")).toBeInTheDocument();
    expect(screen.queryByTestId("group-finding-count")).not.toBeInTheDocument();
    const runReadsBefore = count(api.calls, `GET /pulls/${PR_ID}/runs`);

    // The run finishes server-side; only the 4 s poll of the active runs can notice it.
    api.reviews = [REVIEW];
    api.active = [];

    // The new finding is counted on the tab, and all three caches were read again.
    expect(await screen.findByTestId("group-finding-count", {}, { timeout: 6000 })).toHaveTextContent("● 1");
    expect(FakeEventSource.instances).toHaveLength(0);
    await waitFor(() => expect(count(api.calls, `GET /pulls/${PR_ID}/smart-diff`)).toBeGreaterThanOrEqual(2));
    expect(count(api.calls, `GET /pulls/${PR_ID}/runs`)).toBeGreaterThan(runReadsBefore);
  }, 10_000);
});

/**
 * PR detail page — PR Brief navigation into Files changed (spec: specs/pr-brief.md AC-023, AC-024,
 * AC-031..AC-034, AC-037, AC-038, C-08). The URL (`tab`, `file`, `line`) is the contract between the
 * Overview tab and the Files changed tab; `router.replace` calls are recorded in `url.replaced`.
 */
describe("PR detail page — brief navigation (C-08)", () => {
  let scroll: ScrollMock;
  beforeEach(() => {
    scroll = mockScrollIntoView();
  });
  afterEach(() => scroll.restore());

  const TARGET = "/repos/repo-1/pulls/482?tab=diff&file=src%2Fconfig.ts";

  it("a Review focus click replaces the URL with tab=diff, the URL-encoded file and the line in ONE update, then opens Files changed on that line", async () => {
    installApi();
    url.search = "tab=overview";
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /hardcoded key lands here/ }));

    expect(url.replaced).toEqual([`${TARGET}&line=12`]);
    // Files changed is now showing, with the target line marked and scrolled to
    expect(await screen.findByTestId("smart-diff-groups")).toBeInTheDocument();
    const marked = await waitFor(() => {
      const el = document.querySelector("[data-target-line]");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(marked).toHaveAttribute("data-target-line", "12");
    expect(marked).toHaveTextContent("stripeKey: 'sk_live_x',");
    expect(scroll.scrolled).toContain(marked);
  });

  it("a risk ref click opens the file at the first line of its range; a bare file ref carries no line param", async () => {
    installApi();
    url.search = "tab=overview";
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /Config exposes a key/ }));
    await user.click(screen.getByRole("button", { name: "src/config.ts:11-12" }));
    expect(url.replaced).toEqual([`${TARGET}&line=11`]);

    // back on Overview (tab click drops file/line), then the bare ref
    await user.click(screen.getByRole("button", { name: /Overview/ }));
    await user.click(await screen.findByRole("button", { name: /Config exposes a key/ }));
    await user.click(screen.getByRole("button", { name: "src/config.ts" }));
    expect(url.replaced.at(-1)).toBe(TARGET);
    expect(new URL(url.replaced.at(-1)!, "http://x").searchParams.has("line")).toBe(false);
  });

  it("a ref to a file outside the PR's diff shows the message, keeps the Overview tab and does not touch the URL", async () => {
    installApi();
    url.search = "tab=overview";
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /caller of a changed symbol/ }));
    expect(screen.getByTestId("focus-file-not-in-diff")).toHaveTextContent("File not in this PR's diff");

    await user.click(screen.getByRole("button", { name: /Config exposes a key/ }));
    await user.click(screen.getByRole("button", { name: "lib/not-in-pr.ts:3" }));
    expect(screen.getByTestId("risk-file-not-in-diff")).toHaveTextContent("File not in this PR's diff");

    expect(url.replaced).toEqual([]);
    expect(url.search).toBe("tab=overview");
    expect(screen.queryByTestId("smart-diff-groups")).not.toBeInTheDocument();
  });

  it("switching tabs drops file and line from the URL so the target does not re-fire", async () => {
    installApi();
    url.search = "tab=diff&file=src%2Fconfig.ts&line=12";
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(document.querySelector("[data-target-line]")).not.toBeNull());
    await user.click(screen.getByRole("button", { name: /Overview/ }));

    expect(url.replaced).toEqual(["/repos/repo-1/pulls/482?tab=overview"]);

    await user.click(screen.getByRole("button", { name: /Files changed/ }));
    expect(await screen.findByTestId("smart-diff-groups")).toBeInTheDocument();
    expect(url.search).toBe("tab=diff");
    expect(document.querySelector("[data-target-line]")).toBeNull();
  });

  it("reads ?file= and ?line= on load: a line beyond the diff shows the notice, a missing or invalid line scrolls to the file only", async () => {
    installApi();
    url.search = "tab=diff&file=src%2Fconfig.ts&line=999";
    renderPage();
    expect(await screen.findByTestId("target-notice")).toHaveTextContent("Line 999 is not in the diff — showing file");
    cleanup();
    scroll.scrolled.length = 0;

    for (const search of ["tab=diff&file=src%2Fconfig.ts", "tab=diff&file=src%2Fconfig.ts&line=abc", "tab=diff&file=src%2Fconfig.ts&line=0"]) {
      url.search = search;
      renderPage();
      await screen.findByTestId("smart-diff-groups");
      await waitFor(() => expect(scroll.scrolled).toHaveLength(1));
      expect(scroll.scrolled[0]).toHaveTextContent("src/config.ts");
      expect(document.querySelector("[data-target-line]")).toBeNull();
      expect(screen.queryByTestId("target-notice")).not.toBeInTheDocument();
      cleanup();
      scroll.scrolled.length = 0;
    }
  });
});
