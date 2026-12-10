import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReviewRecord, RunSummary } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { finding } from "@/test/findings";
import { briefResponse, makeBrief, makeReview, makeRun } from "@/test/brief";
import { OverviewTab } from "./OverviewTab";

/**
 * Overview tab (spec: specs/pr-brief.md AC-001, AC-070, AC-071, C-08). `fetch` is the only boundary
 * mocked: the tab reads /brief, /reviews and /runs for the verdict banner and the section, plus the
 * data of the Intent / Blast radius / Prior PRs panels below it.
 */

const PR_ID = "pr-1";
const CHANGED = ["src/auth/session.ts", "src/auth/jwt.ts"];

function installApi(opts: { reviews?: ReviewRecord[]; runs?: RunSummary[] } = {}) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path === `/pulls/${PR_ID}/brief`) return json(briefResponse(makeBrief({ summary: "Stored summary." })));
      if (path === `/pulls/${PR_ID}/reviews`) return json(opts.reviews ?? []);
      if (path === `/pulls/${PR_ID}/runs`) return json(opts.runs ?? []);
      if (path === `/pulls/${PR_ID}/intent`) return json({ intent: null });
      if (path === `/pulls/${PR_ID}/prior-prs`) return json({ history: [] });
      if (path === `/pulls/${PR_ID}/blast`) return json({ changed_symbols: [], downstream: [], summary: "" });
      return json({ error: { code: "not_found", message: path } }, 404);
    }),
  );
}

function renderTab(prBody: string | null = "PR body text") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onOpenFile = vi.fn();
  render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <OverviewTab
          prId={PR_ID}
          prBody={prBody}
          repoId="repo-1"
          repoFullName="acme/payments-api"
          headSha="abc1234"
          changedPaths={CHANGED}
          onOpenFile={onOpenFile}
        />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  return { onOpenFile, qc };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const follows = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("OverviewTab — PR Brief section", () => {
  it("renders the PR Brief section above the Intent, Blast radius and Prior PRs panels", async () => {
    installApi();
    renderTab();

    expect(await screen.findByText("Stored summary.")).toBeInTheDocument();
    const brief = screen.getByTestId("pr-brief");
    const intent = await screen.findByTestId("intent-panel");
    const blast = await screen.findByTestId("blast-panel");
    const prior = await screen.findByTestId("prior-prs");

    expect(follows(brief, intent)).toBe(true);
    expect(follows(brief, blast)).toBe(true);
    expect(follows(brief, prior)).toBe(true);
    // the PR description stays last
    expect(follows(prior, screen.getByText("PR body text"))).toBe(true);
  });

  it("passes onOpenFile through: clicking a focus item on a changed file hands over the file and line", async () => {
    installApi();
    const user = userEvent.setup();
    const { onOpenFile } = renderTab();

    await user.click(await screen.findByRole("button", { name: /token lifetime is set here/ }));
    expect(onOpenFile).toHaveBeenCalledWith("src/auth/session.ts", 12);
  });
});

describe("OverviewTab — verdict banner (AC-070, AC-071)", () => {
  it("shows the banner of the newest review that has a verdict, with its run's cost, inside the PR Brief section above the summary", async () => {
    const reviews = [
      // newest first, as the API lists them; the newest one has no verdict and must be skipped
      makeReview({ id: "r-summary", kind: "summary", verdict: null, run_id: "run-s", created_at: "2026-11-25T10:00:00Z", summary: "just a summary" }),
      makeReview({
        id: "r-new",
        run_id: "run-new",
        verdict: "request_changes",
        agent_name: "Security",
        summary: "Two blocking problems.",
        score: 61,
        created_at: "2026-11-20T10:00:00Z",
        findings: [
          finding({ id: "c1", severity: "CRITICAL" }),
          finding({ id: "c2", severity: "CRITICAL", dismissed_at: "2026-11-21T00:00:00Z" }),
          finding({ id: "w1", severity: "WARNING" }),
        ],
      }),
      makeReview({ id: "r-old", run_id: "run-old", verdict: "approve", agent_name: "Style", summary: "Looks fine.", created_at: "2026-11-01T10:00:00Z" }),
    ];
    const runs = [
      makeRun({ run_id: "run-new", cost_usd: 0.05, tokens_in: 2000, tokens_out: 500 }),
      makeRun({ run_id: "run-old", cost_usd: 0.9, tokens_in: 1, tokens_out: 1 }),
    ];
    installApi({ reviews, runs });
    renderTab();

    const brief = await screen.findByTestId("pr-brief");
    expect(await within(brief).findByText("Request changes")).toBeInTheDocument();
    expect(within(brief).getByText("Two blocking problems.")).toBeInTheDocument();
    expect(within(brief).getByText("Security")).toBeInTheDocument();
    // 3 findings, 1 open CRITICAL blocker
    expect(within(brief).getByText(/3 findings · 1 blockers/)).toBeInTheDocument();
    expect(within(brief).getByText("61")).toBeInTheDocument();
    // usage comes from the matching run row (not the older one)
    expect(within(brief).getByTestId("run-cost")).toHaveTextContent("$0.050 · 2K→500");
    // exactly one banner; the older approve review is not shown
    expect(within(brief).queryByText("Approve")).not.toBeInTheDocument();
    expect(within(brief).queryByText("just a summary")).not.toBeInTheDocument();

    // banner sits between the header and the summary
    expect(follows(within(brief).getByRole("button", { name: "Refresh brief" }), within(brief).getByText("Request changes"))).toBe(true);
    expect(follows(within(brief).getByText("Request changes"), within(brief).getByTestId("brief-summary"))).toBe(true);
  });

  it("renders no banner while the PR has no review with a verdict", async () => {
    installApi({ reviews: [makeReview({ kind: "summary", verdict: null })], runs: [makeRun()] });
    const { qc } = renderTab();

    expect(await screen.findByText("Stored summary.")).toBeInTheDocument();
    // let every read (/reviews, /runs, …) settle before asserting the absence
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    // the (verdict-less) review was read, so the missing banner is a decision, not a pending fetch
    expect(qc.getQueryData(["reviews", PR_ID])).toHaveLength(1);
    expect(screen.queryByTestId("run-cost")).not.toBeInTheDocument();
    expect(screen.queryByText("PR SCORE")).not.toBeInTheDocument();
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
  });
});
