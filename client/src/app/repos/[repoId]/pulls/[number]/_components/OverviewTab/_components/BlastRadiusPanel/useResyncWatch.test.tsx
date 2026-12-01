import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RESYNC_WATCH_MAX_MS } from "./constants";
import { useResyncWatch } from "./useResyncWatch";

const REPO_ID = "repo-1";
const PR_ID = "pr-1";

let indexState: { lastIndexedSha: string; updatedAt: string };
let stateFetches: number;

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useResyncWatch(REPO_ID, PR_ID), { wrapper });
  return { ...hook, invalidate };
}

beforeEach(() => {
  vi.useFakeTimers();
  indexState = { lastIndexedSha: "sha-1", updatedAt: "2026-11-30T10:00:00Z" };
  stateFetches = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path !== `/repos/${REPO_ID}/index-state`) return new Response("{}", { status: 404 });
      stateFetches += 1;
      return new Response(JSON.stringify({ status: "partial", filesIndexed: 1, filesSkipped: 0, ...indexState }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useResyncWatch", () => {
  it("polls after begin() and, once lastIndexedSha advances, stops and invalidates the blast query", async () => {
    const { result, invalidate } = setup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10); // baseline state loads
    });
    expect(result.current.watching).toBe(false);

    act(() => result.current.begin());
    expect(result.current.watching).toBe(true);

    // Index unchanged: still watching, nothing invalidated, state is re-polled.
    const before = stateFetches;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    expect(stateFetches).toBeGreaterThan(before);
    expect(result.current.watching).toBe(true);
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ["pull-blast", PR_ID] });

    // The resync finishes: a new SHA is indexed.
    indexState = { ...indexState, lastIndexedSha: "sha-2" };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    expect(result.current.watching).toBe(false);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["pull-blast", PR_ID] });
  });

  it("also treats an advanced updatedAt as completion", async () => {
    const { result, invalidate } = setup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    act(() => result.current.begin());

    indexState = { ...indexState, updatedAt: "2026-11-30T10:05:00Z" };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    expect(result.current.watching).toBe(false);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["pull-blast", PR_ID] });
  });

  it("gives up after RESYNC_WATCH_MAX_MS when the index never advances, without invalidating", async () => {
    const { result, invalidate } = setup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    act(() => result.current.begin());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESYNC_WATCH_MAX_MS - 1000);
    });
    expect(result.current.watching).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.watching).toBe(false);
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ["pull-blast", PR_ID] });

    // Polling really stopped.
    const after = stateFetches;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(stateFetches).toBe(after);
  });
});
