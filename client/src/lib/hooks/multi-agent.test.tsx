import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentRunStatus, MultiAgentRun } from "@devdigest/shared";
import { makeColumn, makeRun } from "@/test/multi-agent";
import {
  useAgentRunEstimates,
  useLatestMultiAgentRun,
  useMultiAgentRun,
  useStartMultiAgentRun,
} from "./multi-agent";

/** Boundary faked: `fetch`. The real hooks, `api` and react-query run. */

type Call = { method: string; path: string; body: unknown };
let calls: Call[];
let handler: (call: Call) => { status?: number; body: unknown };

function installFetch() {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const call: Call = {
        method: init?.method ?? "GET",
        path: u.pathname + u.search,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      const r = handler(call);
      const status = r.status ?? 200;
      return { ok: status < 400, status, statusText: "", json: async () => r.body };
    }),
  );
}

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  handler = () => ({ body: {} });
  installFetch();
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const flush = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const gets = (path: string) => calls.filter((c) => c.method === "GET" && c.path === path).length;

function run(statuses: AgentRunStatus[]): MultiAgentRun {
  return makeRun({
    id: "m1",
    columns: statuses.map((status, i) => makeColumn({ run_id: `run-${i}`, status })),
  });
}

const PATH = "/multi-agent-runs/m1";
const statusesOf = (data: MultiAgentRun | undefined) => data?.columns.map((c) => c.status);

describe("useMultiAgentRun — the results page follows a run without a reload (AC-041)", () => {
  it("polls every 2 s while a column is running, shows a stored change within 3 s, then stops", async () => {
    let server = run(["running", "queued"]);
    handler = () => ({ body: server });
    const { result } = renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await flush(50);
    expect(statusesOf(result.current.data)).toEqual(["running", "queued"]);
    expect(gets(PATH)).toBe(1);

    await flush(1800);
    expect(gets(PATH)).toBe(1);
    await flush(250);
    expect(gets(PATH)).toBe(2);

    // The server stores new statuses; they must be visible within 3 s.
    server = run(["done", "running"]);
    await flush(3000);
    expect(statusesOf(result.current.data)).toEqual(["done", "running"]);

    server = run(["done", "done"]);
    await flush(3000);
    expect(statusesOf(result.current.data)).toEqual(["done", "done"]);
    const afterEnd = gets(PATH);
    await flush(20_000);
    expect(gets(PATH)).toBe(afterEnd);
  });

  it("keeps polling while the only unfinished column is queued", async () => {
    let server = run(["done", "queued"]);
    handler = () => ({ body: server });
    const { result } = renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await flush(50);

    server = run(["done", "running"]);
    await flush(3000);
    expect(statusesOf(result.current.data)).toEqual(["done", "running"]);
  });

  it("does not poll a run whose columns are all done, failed or cancelled (EC-10: reaped runs end it)", async () => {
    handler = () => ({ body: run(["done", "failed", "cancelled"]) });
    renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await flush(50);
    await flush(20_000);
    expect(gets(PATH)).toBe(1);
  });

  it("asks nothing without a run id", async () => {
    renderHook(() => useMultiAgentRun(undefined), { wrapper });
    await flush(5000);
    expect(calls).toEqual([]);
  });
});

describe("a finished agent run refreshes the PR page's cached results", () => {
  const KEYS = ["reviews", "pr-runs", "smart-diff"];
  const cachePrPage = () => {
    for (const key of KEYS) for (const pr of ["pr-482", "pr-other"]) client.setQueryData([key, pr], []);
  };
  const stale = (pr: string) => KEYS.filter((key) => client.getQueryState([key, pr])?.isInvalidated);

  it("marks reviews, run history and smart diff stale each time a column finishes, for this PR only", async () => {
    let server = run(["running", "queued"]);
    handler = () => ({ body: server });
    cachePrPage();
    renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await flush(3000);
    // Nothing has finished yet, so the cached results are still right.
    expect(stale("pr-482")).toEqual([]);

    server = run(["done", "running"]);
    await flush(3000);
    // The first agent stored its review.
    expect(stale("pr-482")).toEqual(KEYS);

    cachePrPage();
    server = run(["done", "failed"]);
    await flush(3000);
    // The last agent run ended too, even though it failed.
    expect(stale("pr-482")).toEqual(KEYS);
    // Another PR's cache is not touched.
    expect(stale("pr-other")).toEqual([]);
  });

  it("does the same when the page opens on a run that already finished", async () => {
    handler = () => ({ body: run(["done", "done"]) });
    cachePrPage();
    renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await flush(50);
    // The run ended while nobody watched it.
    expect(stale("pr-482")).toEqual(KEYS);
  });

  it("starting a run marks them stale, so a run that ends unwatched is not hidden by the cache", async () => {
    handler = () => ({ body: { multi_agent_run_id: "m2", runs: [] } });
    cachePrPage();
    const { result } = renderHook(() => useStartMultiAgentRun(), { wrapper });
    await act(async () => void (await result.current.mutateAsync({ prId: "pr-482", agentIds: ["a"] })));
    // The next visit to the PR page reads all three again.
    expect(stale("pr-482")).toEqual(KEYS);
  });
});

describe("estimates and the latest run", () => {
  it("reads the estimates from GET /agents/run-estimates", async () => {
    const estimates = [{ agent_id: "a", avg_duration_ms: 8200, avg_cost_usd: 0.06, sample_size: 10 }];
    handler = () => ({ body: estimates });
    const { result } = renderHook(() => useAgentRunEstimates(), { wrapper });
    await flush(50);
    expect(gets("/agents/run-estimates")).toBe(1);
    expect(result.current.data).toEqual(estimates);
  });

  it("reads the PR's latest run, and asks nothing while no PR is selected (AC-023)", async () => {
    handler = () => ({ body: { latest: { id: "m1", ran_at: "2026-12-24T10:00:00.000Z" } } });
    const { result, rerender } = renderHook(({ prId }) => useLatestMultiAgentRun(prId), {
      wrapper,
      initialProps: { prId: null as string | null },
    });
    await flush(50);
    expect(calls).toEqual([]);

    rerender({ prId: "pr-1" });
    await flush(50);
    expect(gets("/pulls/pr-1/multi-agent")).toBe(1);
    expect(result.current.data?.latest?.id).toBe("m1");
  });
});

describe("useStartMultiAgentRun", () => {
  it("posts the ticked agent ids, returns the run id and refreshes the PR's latest run", async () => {
    let latest: { id: string; ran_at: string } | null = null;
    handler = (call) => {
      if (call.method === "POST") {
        latest = { id: "m2", ran_at: "2026-12-24T11:00:00.000Z" };
        return { body: { multi_agent_run_id: "m2", runs: [] } };
      }
      return { body: { latest } };
    };
    const { result } = renderHook(
      () => ({ latest: useLatestMultiAgentRun("pr-1"), start: useStartMultiAgentRun() }),
      { wrapper },
    );
    await flush(50);
    expect(result.current.latest.data?.latest).toBeNull();

    let response: { multi_agent_run_id: string | null } | undefined;
    await act(async () => {
      response = await result.current.start.mutateAsync({ prId: "pr-1", agentIds: ["a", "b"] });
    });
    await flush(50);

    expect(calls.filter((c) => c.method === "POST")).toEqual([
      { method: "POST", path: "/pulls/pr-1/review", body: { agentIds: ["a", "b"] } },
    ]);
    expect(response?.multi_agent_run_id).toBe("m2");
    expect(result.current.latest.data?.latest?.id).toBe("m2");
  });

  it("surfaces a rejected run as an error instead of an accepted one (AC-008)", async () => {
    handler = () => ({ status: 404, body: { error: { code: "not_found", message: "Agent not found" } } });
    const { result } = renderHook(() => useStartMultiAgentRun(), { wrapper });

    let failure: unknown;
    await act(async () => {
      failure = await result.current
        .mutateAsync({ prId: "pr-1", agentIds: ["gone"] })
        .then(() => null, (e) => e);
    });
    await flush(50);

    expect(failure).toMatchObject({ status: 404, message: "Agent not found" });
    expect(result.current.isError).toBe(true);
    expect(result.current.data).toBeUndefined();
  });
});
