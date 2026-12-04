import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PriorPrsResponse } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { PriorPrs } from "./PriorPrs";

const PR_ID = "pr-1";
const msg = testMessages.blast;

const HISTORY: PriorPrsResponse["history"] = [
  {
    pr_number: 118,
    title: "Rotate session tokens",
    merged_at: "2026-11-02T09:30:00Z",
    author: "mira",
    files_overlap: ["src/auth/session.ts", "src/auth/jwt.ts"],
    notes: "",
  },
  { pr_number: 97, title: "Add refresh endpoint", merged_at: "2026-10-12T14:00:00Z", author: "joao", files_overlap: [], notes: "" },
];

function installApi(body: PriorPrsResponse | Response | (() => Response | PriorPrsResponse)) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      calls.push(path);
      if (path !== `/pulls/${PR_ID}/prior-prs`) return new Response("{}", { status: 404 });
      const out = typeof body === "function" ? body() : body;
      return out instanceof Response
        ? out
        : new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

function renderPrior(repoFullName: string | null = "acme/payments-api", prId: string | null = PR_ID) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <PriorPrs prId={prId} repoFullName={repoFullName} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PriorPrs", () => {
  it("lists earlier PRs with a link to each PR on GitHub, author, merge date and overlapping files", async () => {
    installApi({ history: HISTORY });
    renderPrior();

    const items = await screen.findAllByTestId("prior-pr");
    expect(items).toHaveLength(2);
    expect(screen.getByRole("region", { name: msg.priorPrs.title })).toBeInTheDocument();

    const first = items[0]!;
    const link = within(first).getByRole("link", { name: "#118" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/payments-api/pull/118");
    expect(link).toHaveAttribute("target", "_blank");
    expect(first).toHaveTextContent("Rotate session tokens");
    expect(first).toHaveTextContent("mira");
    expect(first).toHaveTextContent("merged 2026-11-02");
    expect(first).toHaveTextContent("Files: src/auth/session.ts, src/auth/jwt.ts");

    // A PR with no overlap list renders no "Files:" line.
    expect(items[1]!).not.toHaveTextContent("Files:");
    expect(within(items[1]!).getByRole("link", { name: "#97" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/pull/97",
    );
    expect(screen.queryByTestId("prior-prs-empty")).toBeNull();
    expect(screen.queryByTestId("prior-prs-degraded")).toBeNull();
  });

  it("renders PR numbers as plain text when the repo name is not known yet", async () => {
    installApi({ history: HISTORY });
    renderPrior(null);

    expect(await screen.findByText("#118")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows the empty text when there is no history and nothing is degraded", async () => {
    installApi({ history: [] });
    renderPrior();

    expect(await screen.findByText(msg.priorPrs.empty)).toBeInTheDocument();
    expect(screen.queryByTestId("prior-pr")).toBeNull();
    expect(screen.queryByTestId("prior-prs-degraded")).toBeNull();
  });

  it.each([
    ["no_github_token", msg.priorPrs.degraded.no_github_token],
    ["github_failed", msg.priorPrs.degraded.github_failed],
    ["rate_limited", msg.priorPrs.degraded.rate_limited],
  ] as const)("degraded reason %s shows its own text instead of the empty text", async (reason, text) => {
    installApi({ history: [], degraded: true, reason });
    renderPrior();

    const note = await screen.findByTestId("prior-prs-degraded");
    expect(note).toHaveTextContent(text);
    expect(note).toHaveAttribute("data-reason", reason);
    expect(screen.queryByText(msg.priorPrs.empty)).toBeNull();
  });

  it("shows the degraded text and still lists whatever history came back", async () => {
    installApi({ history: HISTORY, degraded: true, reason: "rate_limited" });
    renderPrior();

    expect(await screen.findByText(msg.priorPrs.degraded.rate_limited)).toBeInTheDocument();
    expect(screen.getAllByTestId("prior-pr")).toHaveLength(2);
  });

  it("shows a loading state, then an error with retry on a failed request", async () => {
    const user = userEvent.setup();
    let attempt = 0;
    const calls = installApi(() => {
      attempt += 1;
      return attempt === 1
        ? new Response(JSON.stringify({ error: { code: "internal_error", message: "boom" } }), { status: 500 })
        : { history: HISTORY };
    });
    renderPrior();

    expect(screen.getByRole("status", { name: msg.priorPrs.loading })).toBeInTheDocument();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(msg.priorPrs.error);

    await user.click(within(alert).getByRole("button", { name: msg.retry }));
    expect(await screen.findAllByTestId("prior-pr")).toHaveLength(2);
    expect(calls).toHaveLength(2);
  });

  it("renders nothing and makes no request without a PR id", () => {
    const calls = installApi({ history: HISTORY });
    renderPrior("acme/payments-api", null);
    expect(screen.queryByTestId("prior-prs")).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
