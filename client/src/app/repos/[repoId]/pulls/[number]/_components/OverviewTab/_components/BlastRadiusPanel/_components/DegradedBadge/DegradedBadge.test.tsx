import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BlastDegradedReason } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { DegradedBadge } from "./DegradedBadge";

const msg = testMessages.blast;
const REPO_ID = "repo-1";

function installApi(resyncStatus = 202) {
  const calls: Array<{ method: string; path: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      const method = init?.method ?? "GET";
      calls.push({ method, path });
      if (method === "POST" && path === `/repos/${REPO_ID}/resync`) {
        return resyncStatus === 202
          ? new Response(JSON.stringify({ status: "started" }), { status: 202, headers: { "content-type": "application/json" } })
          : new Response(JSON.stringify({ error: { code: "internal", message: "boom" } }), {
              status: resyncStatus,
              headers: { "content-type": "application/json" },
            });
      }
      return new Response(JSON.stringify({ error: { code: "not_found", message: path } }), { status: 404 });
    }),
  );
  return calls;
}

function renderBadge(reason: BlastDegradedReason | undefined, onResynced = vi.fn(), watching = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <DegradedBadge reason={reason} repoId={REPO_ID} watching={watching} onResynced={onResynced} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  return onResynced;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DegradedBadge", () => {
  it.each([
    ["index_partial", msg.degraded.index_partial, true],
    ["index_failed", msg.degraded.index_failed, true],
    ["no_data", msg.degraded.no_data, true],
    ["flag_off", msg.degraded.flag_off, false],
    ["repo_too_large", msg.degraded.repo_too_large, false],
  ] as const)("reason %s shows its text; resync button visible=%s (SC-008)", (reason, text, resyncable) => {
    installApi();
    renderBadge(reason);
    expect(screen.getByText(text)).toBeInTheDocument();
    const button = screen.queryByRole("button", { name: msg.resync });
    if (resyncable) expect(button).toBeInTheDocument();
    else expect(button).toBeNull();
  });

  it("shows the matrix texts verbatim", () => {
    installApi();
    renderBadge("index_partial");
    expect(screen.getByText("Index is partial: some callers may be missing")).toBeInTheDocument();
  });

  it("shows the generic fallback text and no resync button when the server gave no reason", () => {
    installApi();
    renderBadge(undefined);
    expect(screen.getByText(msg.degraded.unknown)).toBeInTheDocument();
    expect(screen.getByText("Blast radius data may be incomplete.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("clicking resync POSTs /repos/:id/resync and then calls onResynced", async () => {
    const user = userEvent.setup();
    const calls = installApi();
    const onResynced = renderBadge("index_partial");

    await user.click(screen.getByRole("button", { name: msg.resync }));

    await waitFor(() => expect(onResynced).toHaveBeenCalledTimes(1));
    expect(calls.filter((c) => c.method === "POST")).toEqual([{ method: "POST", path: `/repos/${REPO_ID}/resync` }]);
  });

  it("does not call onResynced when the resync request fails", async () => {
    const user = userEvent.setup();
    const calls = installApi(500);
    const onResynced = renderBadge("no_data");

    await user.click(screen.getByRole("button", { name: msg.resync }));

    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    // Let the rejected mutation settle, then confirm the callback never ran.
    await waitFor(() => expect(screen.getByRole("button", { name: msg.resync })).toBeInTheDocument());
    expect(onResynced).not.toHaveBeenCalled();
  });

  it("shows the busy label while the panel is watching the index after a resync", () => {
    installApi();
    renderBadge("index_partial", vi.fn(), true);
    expect(screen.getByRole("button", { name: msg.resyncing })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: msg.resync })).toBeNull();
  });
});
