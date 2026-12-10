import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { briefResponse, makeBrief, makeFocus, makeRisk } from "@/test/brief";
import { PrBriefSection } from "./PrBriefSection";

/**
 * PR Brief section on the Overview tab (spec: specs/pr-brief.md AC-002..AC-005, AC-010, AC-011,
 * AC-016, AC-017, AC-040, AC-045, AC-046, AC-080). Only `fetch` is mocked: GET /pulls/:id/brief
 * answers the stored brief, POST /pulls/:id/brief is controlled per test.
 */

const PR_ID = "pr-1";
const CHANGED = ["src/auth/session.ts", "src/auth/jwt.ts"];

const STORED = makeBrief({ summary: "Stored summary." });
const FRESH = makeBrief({
  summary: "Fresh summary.",
  risks: { risks: [makeRisk({ title: "Fresh risk" })] },
  review_focus: [makeFocus({ reason: "fresh focus reason" })],
});

type PostMode = "ok" | "fail" | "hold";

function installApi(opts: { initial: PrBriefResponse; post?: PostMode; getFails?: boolean }) {
  const calls: string[] = [];
  let stored: PrBriefResponse = opts.initial;
  let release: (() => void) | null = null;
  let mode: PostMode = opts.post ?? "ok";
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  let getFails = opts.getFails ?? false;

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      const method = init?.method ?? "GET";
      calls.push(`${method} ${path}`);
      if (path !== `/pulls/${PR_ID}/brief`) return json({ error: { code: "not_found", message: path } }, 404);
      if (method === "GET") {
        return getFails ? json({ error: { code: "internal_error", message: "boom" } }, 500) : json(stored);
      }
      if (mode === "hold") await new Promise<void>((r) => (release = r));
      if (mode === "fail") return json({ error: { code: "external_service_error", message: "model returned invalid output" } }, 502);
      stored = briefResponse(FRESH, false);
      return json(stored);
    }),
  );
  return {
    calls,
    count: (entry: string) => calls.filter((c) => c === entry).length,
    /** Let a held POST answer (with the current mode's outcome). */
    release: (next: PostMode = "ok") => {
      mode = next;
      release?.();
    },
    setPost: (next: PostMode) => (mode = next),
    healGet: () => (getFails = false),
  };
}

const POST = `POST /pulls/${PR_ID}/brief`;
const GET = `GET /pulls/${PR_ID}/brief`;

function renderSection(props: Partial<React.ComponentProps<typeof PrBriefSection>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onOpenFile = vi.fn();
  render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <PrBriefSection prId={PR_ID} changedPaths={CHANGED} onOpenFile={onOpenFile} {...props} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  return { onOpenFile };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const retryButtons = () => screen.queryAllByRole("button", { name: "Retry" });

describe("PrBriefSection — no stored brief", () => {
  it("shows the empty text and Generate, sends no request on mount, then exactly one POST per click and renders the brief without a reload", async () => {
    const api = installApi({ initial: briefResponse(null), post: "hold" });
    const user = userEvent.setup();
    renderSection();

    expect(await screen.findByText("Brief not available yet.")).toBeInTheDocument();
    const region = screen.getByRole("region", { name: "PR Brief" });
    expect(within(region).getByText(/Generating makes one model request/)).toBeInTheDocument();
    // no brief → no refresh button, no summary
    expect(screen.queryByRole("button", { name: "Refresh brief" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("brief-summary")).not.toBeInTheDocument();
    expect(api.count(POST)).toBe(0);

    // click: the POST is sent once; while it is pending the button is disabled and a skeleton shows
    const generate = screen.getByRole("button", { name: "Generate brief" });
    await user.click(generate);
    await waitFor(() => expect(api.count(POST)).toBe(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate brief" })).toBeDisabled());
    expect(screen.getByRole("status", { name: "Generating the brief…" })).toBeInTheDocument();
    // the empty block stays above the skeleton
    expect(screen.getByText("Brief not available yet.")).toBeInTheDocument();

    // a second click while pending does not send another request
    await user.click(screen.getByRole("button", { name: "Generate brief" }));
    expect(api.count(POST)).toBe(1);

    // the POST resolves → the brief renders in place
    api.release("ok");
    expect(await screen.findByText("Fresh summary.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Risk areas" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Review focus" })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Generating the brief…" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate brief" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh brief" })).toBeEnabled();
    // shown from the POST answer: the GET was not repeated
    expect(api.count(GET)).toBe(1);
    expect(api.count(POST)).toBe(1);
  });

  it("a failed POST (502) shows an inline error with the server message and Retry; Retry sends a second POST and the brief appears", async () => {
    const api = installApi({ initial: briefResponse(null), post: "fail" });
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole("button", { name: "Generate brief" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't generate the brief.");
    expect(alert).toHaveTextContent("model returned invalid output");
    expect(api.count(POST)).toBe(1);

    api.setPost("ok");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Fresh summary.")).toBeInTheDocument();
    expect(api.count(POST)).toBe(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("PrBriefSection — stored brief", () => {
  it("shows a stored brief on mount with no POST (no model call on read), in the documented order", async () => {
    const api = installApi({ initial: briefResponse(STORED) });
    renderSection({ verdictBanner: <div data-testid="verdict-slot">banner</div> });

    expect(await screen.findByText("Stored summary.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "PR Brief" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate brief" })).not.toBeInTheDocument();
    expect(api.count(POST)).toBe(0);

    // top to bottom: header → verdict banner → summary → intent + risks (left) → blast (right) → review focus
    const order = [
      screen.getByRole("button", { name: "Refresh brief" }),
      screen.getByTestId("verdict-slot"),
      screen.getByTestId("brief-summary"),
      screen.getByRole("region", { name: "Intent" }),
      screen.getByRole("region", { name: "Risk areas" }),
      screen.getByRole("region", { name: "Blast radius" }),
      screen.getByRole("region", { name: "Review focus" }),
    ];
    for (let i = 0; i < order.length - 1; i++) {
      expect(order[i]!.compareDocumentPosition(order[i + 1]!) & Node.DOCUMENT_POSITION_FOLLOWING, `block ${i} precedes block ${i + 1}`).toBeTruthy();
    }
  });

  it("shows the Outdated badge only for a stale brief", async () => {
    installApi({ initial: briefResponse(makeBrief({ head_sha: "abc1234def" }), true) });
    renderSection();
    expect(await screen.findByText("Outdated — generated for abc1234")).toBeInTheDocument();
  });

  it("refresh: one POST, Refresh disabled and a skeleton replaces the body while pending, then the new brief replaces the old one", async () => {
    const api = installApi({ initial: briefResponse(STORED, true), post: "hold" });
    const user = userEvent.setup();
    renderSection();

    await screen.findByText("Stored summary.");
    expect(screen.getByText(/Outdated/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refresh brief" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh brief" })).toBeDisabled());
    expect(api.count(POST)).toBe(1);
    expect(screen.getByRole("status", { name: "Generating the brief…" })).toBeInTheDocument();
    expect(screen.queryByText("Stored summary.")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Risk areas" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Review focus" })).not.toBeInTheDocument();
    // Retry cannot be pressed while the request is pending
    expect(retryButtons().every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    // double click on the disabled button sends nothing more
    await user.click(screen.getByRole("button", { name: "Refresh brief" }));
    expect(api.count(POST)).toBe(1);

    api.release("ok");
    expect(await screen.findByText("Fresh summary.")).toBeInTheDocument();
    expect(screen.queryByText("Stored summary.")).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Risk areas" })).getByText("Fresh risk")).toBeInTheDocument();
    expect(screen.getByText(/fresh focus reason/)).toBeInTheDocument();
    // the new brief is for the current head: the Outdated badge is gone; the Refresh button is usable again
    expect(screen.queryByText(/Outdated/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh brief" })).toBeEnabled();
    expect(api.count(GET)).toBe(1);
  });

  it("a failed refresh keeps the stored brief on screen and adds an inline error with Retry; Retry recovers", async () => {
    const api = installApi({ initial: briefResponse(STORED), post: "fail" });
    const user = userEvent.setup();
    renderSection();

    await screen.findByText("Stored summary.");
    await user.click(screen.getByRole("button", { name: "Refresh brief" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't generate the brief.");
    // the old brief is unchanged
    expect(screen.getByText("Stored summary.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Risk areas" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Review focus" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh brief" })).toBeEnabled();

    api.setPost("ok");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Fresh summary.")).toBeInTheDocument();
    expect(api.count(POST)).toBe(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clicking a risk ref or a focus item hands the file and line to onOpenFile", async () => {
    installApi({ initial: briefResponse(STORED) });
    const user = userEvent.setup();
    const { onOpenFile } = renderSection();

    await user.click(await screen.findByRole("button", { name: /token lifetime is set here/ }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/auth/session.ts", 12);

    await user.click(screen.getByRole("button", { name: /Session token never expires/ }));
    await user.click(screen.getByRole("button", { name: "src/auth/jwt.ts" }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/auth/jwt.ts", null);
  });
});

describe("PrBriefSection — load states", () => {
  it("a failed GET shows 'Couldn't load the PR brief.' with Retry that re-reads (GET) and never generates", async () => {
    const api = installApi({ initial: briefResponse(STORED), getFails: true });
    const user = userEvent.setup();
    renderSection();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load the PR brief.");
    expect(screen.queryByRole("button", { name: "Generate brief" })).not.toBeInTheDocument();

    api.healGet();
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Stored summary.")).toBeInTheDocument();
    expect(api.count(GET)).toBe(2);
    expect(api.count(POST)).toBe(0);
  });

  it("renders nothing and makes no request without a PR id", () => {
    const api = installApi({ initial: briefResponse(null) });
    renderSection({ prId: null });
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(api.calls).toEqual([]);
  });
});
