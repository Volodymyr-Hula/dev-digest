import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord, MultiAgentRun } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { finding, makeColumn, makeRun } from "@/test/multi-agent";
import { mockScrollIntoView, type ScrollMock } from "@/test/scroll";
import { FindingEvalCases } from "@/components/finding-eval-cases";
import { useMultiAgentRun } from "@/lib/hooks/multi-agent";
import { TabsView } from "./TabsView";

/**
 * Tabs view fed by the real query hook, so a finding action is visible only once the run has
 * been read again (spec: specs/multi-agent-review.md, US-05). Only `fetch` is faked.
 */

const secret = (): FindingRecord =>
  finding({
    id: "f-secret",
    severity: "CRITICAL",
    category: "security",
    title: "Hardcoded secret",
    file: "src/config.ts",
    start_line: 10,
    end_line: 12,
    confidence: 0.92,
    rationale: "The key is committed to the repository.",
    suggestion: "Read it from the environment.",
  });

const makeState = (): MultiAgentRun =>
  makeRun({
    columns: [
      makeColumn({
        run_id: "r-sec",
        agent_name: "Security",
        score: 42,
        summary: "One secret must be rotated.",
        duration_ms: 8200,
        cost_usd: 0.06,
        findings: [secret()],
      }),
      makeColumn({ run_id: "r-perf", agent_name: "Performance", status: "failed", error: "Timed out" }),
      makeColumn({ run_id: "r-gen", agent_name: "General", score: 100 }),
    ],
  });

const api = { run: makeState(), posts: [] as string[], failActions: false };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const STAMP = "2026-12-24T10:05:00Z";

const fetchFake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = new URL(String(input)).pathname;
  if (path === "/multi-agent-runs/run-1") return json(api.run);
  const action = /^\/findings\/([^/]+)\/(accept|dismiss|learn)$/.exec(path);
  if (action && init?.method === "POST") {
    api.posts.push(path);
    if (api.failActions) return json({ error: { code: "internal", message: "Boom" } }, 500);
    const target = api.run.columns.flatMap((c) => c.findings).find((f) => f.id === action[1])!;
    if (action[2] === "accept") Object.assign(target, { accepted_at: STAMP, dismissed_at: null });
    if (action[2] === "dismiss") Object.assign(target, { dismissed_at: STAMP, accepted_at: null });
    if (action[2] === "learn") Object.assign(target, { memory_id: "mem-1" });
    return json({ finding: target });
  }
  return json({ error: { code: "not_found", message: "Not found" } }, 404);
});

const onOpenTrace = vi.fn();

function Harness() {
  const { data } = useMultiAgentRun("run-1");
  const [agent, setAgent] = React.useState<string | null>(null);
  if (!data) return null;
  return (
    <FindingEvalCases>
      <TabsView
        columns={data.columns}
        agentParam={agent}
        findingId={null}
        focusSeq={0}
        prId={data.pr_id}
        headSha={data.head_sha}
        repoFullName="acme/payments-api"
        onSelect={setAgent}
        onOpenTrace={onOpenTrace}
      />
    </FindingEvalCases>
  );
}

function renderTabs() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  return render(
    <IntlWrapper>
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>
    </IntlWrapper>,
  );
}

let scroll: ScrollMock;

beforeEach(() => {
  api.run = makeState();
  api.posts = [];
  api.failActions = false;
  onOpenTrace.mockClear();
  vi.stubGlobal("fetch", fetchFake);
  scroll = mockScrollIntoView();
});

afterEach(() => {
  cleanup();
  scroll.restore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const findings = () => within(screen.getByRole("region", { name: "Findings" }));

describe("TabsView", () => {
  it("shows a tab per agent with score or status and the selected agent's summary", async () => {
    const user = userEvent.setup();
    renderTabs();

    const list = await screen.findByRole("tablist", { name: "Agents of this run" });
    const [security, performance, general] = within(list).getAllByRole("tab");
    // Each tab carries the agent's name and score (AC-050).
    expect(security).toHaveAccessibleName(/^Security\s*42$/);
    expect(general).toHaveAccessibleName(/^General\s*100$/);
    // Without a score the tab carries the status instead (AC-050).
    expect(performance).toHaveAccessibleName(/^Performance\s*failed$/);

    const summary = within(screen.getByRole("region", { name: "Review summary" }));
    // The selected tab shows the review summary, score, duration and cost (AC-051).
    expect(summary.getByText("One secret must be rotated.")).toBeInTheDocument();
    expect(summary.getByRole("img", { name: "Score 42" })).toBeInTheDocument();
    expect(summary.getByText("8.2s")).toBeInTheDocument();
    expect(summary.getByText("$0.060")).toBeInTheDocument();

    await user.click(summary.getByRole("button", { name: "View trace of Security" }));
    // View trace asks for the selected agent run (AC-051, AC-043).
    expect(onOpenTrace.mock.calls).toEqual([["r-sec"]]);

    // A finding lists severity, category, title, file with lines and confidence (AC-052, NFR-03).
    expect(findings().getByText("Critical")).toBeInTheDocument();
    expect(findings().getByText("security")).toBeInTheDocument();
    expect(findings().getByText("Hardcoded secret")).toBeInTheDocument();
    expect(findings().getByRole("link", { name: "src/config.ts:10-12" })).toBeInTheDocument();
    expect(findings().getByText("92% conf")).toBeInTheDocument();
  });

  it("moves between agents with the keyboard and keeps a failed agent from looking clean", async () => {
    const user = userEvent.setup();
    renderTabs();
    const tabOf = (name: RegExp) => screen.getByRole("tab", { name });
    (await screen.findByRole("tab", { name: /^Security/ })).focus();

    await user.keyboard("{ArrowRight}");
    // Arrow keys move selection and focus to the next tab (NFR-04).
    expect(tabOf(/^Performance/)).toHaveFocus();
    expect(tabOf(/^Performance/)).toHaveAttribute("aria-selected", "true");
    // The failed agent's panel states why (AC-042) and never claims it found nothing (AC-048).
    expect(screen.getByText("Timed out")).toBeInTheDocument();
    expect(screen.queryByText("No findings.")).not.toBeInTheDocument();

    await user.keyboard("{End}");
    // End selects the last agent.
    expect(tabOf(/^General/)).toHaveAttribute("aria-selected", "true");
    // A finished agent without findings says so (AC-048).
    expect(screen.getByText("No findings.")).toBeInTheDocument();

    await user.keyboard("{ArrowRight}");
    // The arrows wrap around to the first tab.
    expect(tabOf(/^Security/)).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    // ...in both directions.
    expect(tabOf(/^General/)).toHaveFocus();
  });

  it("expands a finding, stores Accept and Learn and shows the stored decision", async () => {
    const user = userEvent.setup();
    renderTabs();
    await screen.findByRole("tablist");

    // Collapsed by default: no rationale yet (AC-053).
    expect(findings().queryByText("The key is committed to the repository.")).not.toBeInTheDocument();

    await user.click(findings().getByText("Hardcoded secret"));
    // Expanding shows the original rationale and the suggested fix (AC-053).
    expect(findings().getByText("The key is committed to the repository.")).toBeInTheDocument();
    expect(findings().getByText("Read it from the environment.")).toBeInTheDocument();
    // The expanded finding offers eval-case creation next to Accept, Dismiss and Learn (AC-054).
    expect(findings().getByRole("button", { name: testMessages.eval.findingCase.create })).toBeInTheDocument();
    // Nothing is decided yet.
    expect(findings().queryByText("accepted")).not.toBeInTheDocument();

    await user.click(findings().getByRole("button", { name: "Accept" }));
    // The stored decision is shown once the run is read again (AC-055).
    expect(await findings().findByText("accepted")).toBeInTheDocument();

    await user.click(findings().getByRole("button", { name: "Learn" }));
    // A finding with a memory entry reads "Learned" and cannot be learned twice (AC-058, AC-057).
    expect(await findings().findByRole("button", { name: "Learned" })).toBeDisabled();
    // Exactly the two chosen actions reached the API (AC-055, AC-056).
    expect(api.posts).toEqual(["/findings/f-secret/accept", "/findings/f-secret/learn"]);
  });

  it("stores a dismissal and shows it", async () => {
    const user = userEvent.setup();
    renderTabs();
    await screen.findByRole("tablist");
    await user.click(findings().getByText("Hardcoded secret"));

    await user.click(findings().getByRole("button", { name: "Reject" }));

    // Dismiss is stored and shown on the card, labelled "rejected" (AC-055).
    expect(await findings().findByText("rejected")).toBeInTheDocument();
    expect(api.posts).toEqual(["/findings/f-secret/dismiss"]);
  });

  it("keeps the previous state when a finding action fails", async () => {
    api.failActions = true;
    const user = userEvent.setup();
    renderTabs();
    await screen.findByRole("tablist");
    await user.click(findings().getByText("Hardcoded secret"));

    for (const name of ["Accept", "Learn"]) {
      await user.click(findings().getByRole("button", { name }));
      // The control is usable again once the request has failed (AC-060).
      await waitFor(() => expect(findings().getByRole("button", { name })).toBeEnabled());
    }

    // Both requests were sent and refused.
    expect(api.posts).toEqual(["/findings/f-secret/accept", "/findings/f-secret/learn"]);
    // No decision is shown for a failed Accept (AC-060).
    expect(findings().queryByText("accepted")).not.toBeInTheDocument();
    // A failed Learn does not read "Learned" (AC-060).
    expect(findings().queryByRole("button", { name: "Learned" })).not.toBeInTheDocument();
  });
});
