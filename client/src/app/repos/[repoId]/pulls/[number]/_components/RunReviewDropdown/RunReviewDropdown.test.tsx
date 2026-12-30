import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentRunEstimate } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { makeAgent } from "@/test/multi-agent";
import { apiError, deferred, installFetch, jsonResponse, type Handler } from "@/test/project-context";
import { RunReviewDropdown } from "./RunReviewDropdown";

/**
 * The "Run Review" picker on the PR page (spec: specs/multi-agent-review.md, US-01).
 * Boundaries faked: `fetch` and `next/navigation`; hooks, QueryClient and UI kit are real.
 */

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

const msg = testMessages.prReview.runReview;
const runName = (n: number) => `Run multi-agent review (${n})`;

const agent = (id: string, name: string, enabled = true) =>
  makeAgent({ id, name, enabled, description: `${name} reviewer` });
const AGENTS = [agent("a1", "Security"), agent("a2", "Performance"), agent("a3", "Legacy", false)];
const ESTIMATES: AgentRunEstimate[] = [
  { agent_id: "a1", avg_duration_ms: 8200, avg_cost_usd: 0.06, sample_size: 4 },
  { agent_id: "a2", avg_duration_ms: null, avg_cost_usd: null, sample_size: 0 },
  { agent_id: "a3", avg_duration_ms: 12000, avg_cost_usd: 0.02, sample_size: 1 },
];
const STARTED = { pr_id: "pr-1", multi_agent_run_id: "mar-1", runs: [], reviews: [] };

function setup(props: { warnMerged?: boolean } = {}, routes: Record<string, Handler> = {}) {
  const calls = installFetch({
    "GET /agents": () => jsonResponse(AGENTS),
    "GET /agents/run-estimates": () => jsonResponse(ESTIMATES),
    "POST /pulls/pr-1/review": () => jsonResponse(STARTED),
    ...routes,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <p>page content</p>
        <RunReviewDropdown repoId="repo-1" prId="pr-1" {...props} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  const posts = () => calls.filter((c) => c.method === "POST");
  return { user, calls, posts };
}

const trigger = () => screen.getByRole("button", { name: /run review/i });
const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(name) });
const ticks = () => screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-checked") === "true");

/** Opens the picker and waits until the agent list is there. */
async function openPicker(user: UserEvent) {
  await user.click(trigger());
  await screen.findByRole("checkbox", { name: /Security/ });
}

/** Moves the focus forward with Tab only, so the target must be in the tab order. */
async function tabTo(user: UserEvent, target: HTMLElement) {
  for (let i = 0; i < 12 && document.activeElement !== target; i++) await user.tab();
}

beforeEach(() => {
  nav.push.mockClear();
  nav.replace.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RunReviewDropdown", () => {
  it("lists every agent with name and estimate, ticks only the enabled ones and marks disabled ones", async () => {
    const { user } = setup();
    await openPicker(user);

    const dialog = screen.getByRole("dialog", { name: msg.pickTitle });
    // Every agent of the workspace is listed, the disabled one too (AC-001).
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(3);
    // Each row shows the estimated duration once the estimates arrive (AC-001).
    await waitFor(() => expect(box("Security")).toHaveAccessibleName(/8\.2s/));
    expect(box("Legacy")).toHaveAccessibleName(/12\.0s/);
    // An agent with no past run shows a dash, not a number (AC-019).
    expect(box("Performance")).toHaveAccessibleName(/Performance.*—/);
    // Exactly the enabled agents start ticked (AC-002).
    expect(ticks()).toEqual([true, true, false]);
    // Only the disabled agent carries the "disabled" label (AC-003).
    expect(box("Legacy")).toHaveAccessibleName(new RegExp(msg.disabled));
    expect(box("Security")).not.toHaveAccessibleName(new RegExp(msg.disabled));
    expect(box("Performance")).not.toHaveAccessibleName(new RegExp(msg.disabled));
    // No merged warning on an open PR (AC-009).
    expect(within(dialog).queryByText(msg.mergedWarning)).not.toBeInTheDocument();
  });

  it("counts the ticked agents in the run button and disables it when nothing is ticked", async () => {
    const { user, posts } = setup();
    await openPicker(user);

    // Two enabled agents are ticked (AC-004).
    expect(screen.getByRole("button", { name: runName(2) })).toBeEnabled();
    await user.click(box("Legacy"));
    // N follows a new tick, a disabled agent can be ticked by hand (AC-004).
    expect(screen.getByRole("button", { name: runName(3) })).toBeEnabled();
    await user.click(box("Security"));
    // N follows an untick (AC-004).
    expect(screen.getByRole("button", { name: runName(2) })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: msg.clear }));
    // Clear unticks every agent (AC-006).
    expect(ticks()).toEqual([false, false, false]);
    // With nothing ticked the run button is disabled (AC-005).
    expect(screen.getByRole("button", { name: runName(0) })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: runName(0) }));
    // A disabled button starts no run.
    expect(posts()).toHaveLength(0);
  });

  it("posts exactly the ticked agent ids and opens the results page of the new run", async () => {
    const { user, posts } = setup();
    await openPicker(user);

    await user.click(box("Performance"));
    await user.click(box("Legacy"));
    await user.click(screen.getByRole("button", { name: runName(2) }));

    // An accepted run opens its own results page (AC-007).
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/repos/repo-1/multi-agent/mar-1"));
    // One request, for this PR, naming the ticked agents and nothing else.
    expect(posts().map((c) => c.path)).toEqual(["/pulls/pr-1/review"]);
    expect(Object.keys(posts()[0]!.body)).toEqual(["agentIds"]);
    expect([...posts()[0]!.body.agentIds].sort()).toEqual(["a1", "a3"]);
  });

  it("keeps the picker open with the same ticks when the API rejects the run", async () => {
    const response = deferred<Response>();
    const { user, posts } = setup({}, { "POST /pulls/pr-1/review": () => response.promise });
    await openPicker(user);
    await user.click(box("Security"));
    await user.click(box("Legacy"));

    await user.click(screen.getByRole("button", { name: runName(2) }));
    // While the request is in flight the button cannot start a second run.
    await waitFor(() => expect(posts()).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: msg.running }));
    expect(posts()).toHaveLength(1);

    response.resolve(apiError(500));
    // The request is over and the button is usable again.
    await waitFor(() => expect(screen.getByRole("button", { name: runName(2) })).toBeEnabled());
    // The picker stays open with the user's selection (AC-008).
    expect(screen.getByRole("dialog", { name: msg.pickTitle })).toBeInTheDocument();
    expect(ticks()).toEqual([false, true, true]);
    // A rejected run navigates nowhere.
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("is keyboard operable: Space ticks, Escape closes back to the trigger, reopening resets the ticks", async () => {
    const { user } = setup();
    await tabTo(user, trigger());
    await user.keyboard("{Enter}");
    await screen.findByRole("checkbox", { name: /Legacy/ });

    await tabTo(user, box("Legacy"));
    // Every checkbox is reachable with Tab (NFR-04).
    expect(box("Legacy")).toHaveFocus();
    await user.keyboard(" ");
    // Space ticks the focused checkbox (NFR-04).
    expect(box("Legacy")).toHaveAttribute("aria-checked", "true");

    await user.keyboard("{Escape}");
    // Escape closes the picker (NFR-04).
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Focus returns to the control that opened it (NFR-04).
    expect(trigger()).toHaveFocus();

    await user.keyboard("{Enter}");
    // A reopened picker has exactly the enabled agents ticked again (AC-002).
    expect(ticks()).toEqual([true, true, false]);
  });

  it("closes on a click outside, not on a click inside", async () => {
    const { user } = setup();
    await openPicker(user);

    await user.click(screen.getByText(msg.pickTitle));
    // A click inside keeps the picker open.
    expect(screen.getByRole("dialog", { name: msg.pickTitle })).toBeInTheDocument();

    await user.click(screen.getByText("page content"));
    // A click outside closes it.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("warns about a merged PR and leads to the Agents page from Configure agents", async () => {
    const { user } = setup({ warnMerged: true });
    await openPicker(user);

    // The merged-PR warning is shown inside the picker (AC-009).
    expect(within(screen.getByRole("dialog")).getByText(msg.mergedWarning)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: msg.configureAgents }));
    // "Configure agents…" opens the Agents page (AC-010).
    expect(nav.push).toHaveBeenCalledWith("/agents");
  });

  it("offers a create-agent link instead of the run button when there are no agents", async () => {
    const { user } = setup({}, { "GET /agents": () => jsonResponse([]) });
    await user.click(trigger());

    // The link leads to where an agent is created (AC-011).
    expect(await screen.findByRole("link", { name: msg.createAgent })).toHaveAttribute("href", "/agents");
    // There is nothing to run (AC-011).
    expect(screen.queryByRole("button", { name: /run multi-agent review/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("still starts a run when the estimates fail to load", async () => {
    const { user, calls, posts } = setup({}, { "GET /agents/run-estimates": () => apiError(500) });
    await openPicker(user);
    await waitFor(() => expect(calls.some((c) => c.path === "/agents/run-estimates")).toBe(true));

    // Without estimates every row shows a dash (AC-019).
    for (const name of ["Security", "Performance", "Legacy"]) {
      expect(box(name)).toHaveAccessibleName(/—/);
    }
    await user.click(screen.getByRole("button", { name: runName(2) }));
    // The run is accepted and its results page opens: estimates are not required to run.
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/repos/repo-1/multi-agent/mar-1"));
    expect([...posts()[0]!.body.agentIds].sort()).toEqual(["a1", "a2"]);
  });
});
