import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, waitFor, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { evalAgentDashboard, evalDashboard, evalRunRecord } from "@/test/evals";
import {
  useEvalAgentDashboard,
  useEvalDashboard,
  useStartEvalRuns,
  useCreateEvalCase,
  useDeleteEvalCase,
} from "./evals";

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
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  handler = () => ({ body: {} });
  installFetch();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const gets = (path: string) => calls.filter((c) => c.method === "GET" && c.path === path).length;

describe("eval dashboards refresh on their own (NFR-03)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  });
  const flush = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it("NFR-03: the agent dashboard refetches within 5 s and shows a status change without a reload", async () => {
    let status: "running" | "completed" = "running";
    handler = () => ({
      body: evalAgentDashboard({ latest: evalRunRecord({ status: status === "running" ? "partial" : "completed" }) }),
    });
    const { result } = renderHook(() => useEvalAgentDashboard("agent-1", 30), { wrapper });
    await flush(50);

    // The first load happened exactly once and shows the first status.
    expect(gets("/agents/agent-1/eval-dashboard?days=30")).toBe(1);
    expect(result.current.data?.latest?.status).toBe("partial");

    status = "completed";
    await flush(4900);
    await flush(100);

    // Within 5 s of the first load a second request went out and the new status is in the result.
    expect(gets("/agents/agent-1/eval-dashboard?days=30")).toBeGreaterThanOrEqual(2);
    expect(result.current.data?.latest?.status).toBe("completed");
  });

  it("NFR-03: the workspace dashboard refetches within 5 s and shows the new progress", async () => {
    let running = true;
    handler = () => ({
      body: evalDashboard({
        agents: [{ ...evalDashboard().agents[0]!, running }],
      }),
    });
    const { result } = renderHook(() => useEvalDashboard(), { wrapper });
    await flush(50);

    // The first response says the agent is running.
    expect(result.current.data?.agents[0]?.running).toBe(true);

    running = false;
    await flush(5000);

    // Five seconds later the page has the agent as idle, with no user action.
    expect(gets("/eval-dashboard")).toBeGreaterThanOrEqual(2);
    expect(result.current.data?.agents[0]?.running).toBe(false);
  });

  it("does not poll without an agent id", async () => {
    renderHook(() => useEvalAgentDashboard(null, 30), { wrapper });
    await flush(15_000);

    // A dashboard of no agent is never requested.
    expect(calls).toHaveLength(0);
  });
});

describe("useStartEvalRuns (AC-136, AC-137)", () => {
  const agents = [
    { agentId: "a1", name: "Security reviewer" },
    { agentId: "a2", name: "Style reviewer" },
    { agentId: "a3", name: "Docs reviewer" },
  ];

  it("AC-137: resolves with one entry per agent; a 409 start is reported with its reason, the others keep their run", async () => {
    handler = (c) =>
      c.path === "/agents/a2/eval-runs"
        ? { status: 409, body: { error: { code: "conflict", message: "no active cases" } } }
        : { body: evalRunRecord({ id: `run-${c.path.split("/")[2]}`, status: "running" }) };
    const { result } = renderHook(() => useStartEvalRuns(), { wrapper });

    let outcome!: Awaited<ReturnType<typeof result.current.mutateAsync>>;
    await act(async () => {
      outcome = await result.current.mutateAsync({ agents, trials: 3 });
    });

    // The mutation resolves (does not throw) and keeps the order of the input agents.
    expect(outcome.map((o) => o.agentId)).toEqual(["a1", "a2", "a3"]);
    // The failed agent carries the server's reason and no run.
    expect(outcome[1]).toMatchObject({ name: "Style reviewer", run: null, error: "no active cases" });
    // The agents that started carry their run and no error.
    expect(outcome[0]).toMatchObject({ error: null, run: { id: "run-a1" } });
    expect(outcome[2]).toMatchObject({ error: null, run: { id: "run-a3" } });
    // One POST per agent, each with the chosen trials.
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts.map((p) => p.path).sort()).toEqual(["/agents/a1/eval-runs", "/agents/a2/eval-runs", "/agents/a3/eval-runs"]);
    expect(posts.every((p) => (p.body as { trials: number }).trials === 3)).toBe(true);
    // A rejected start is not a mutation error, so the global error toast does not fire per agent.
    await waitFor(() => expect(result.current.isError).toBe(false));
  });

  it("AC-137: a network failure of one agent is reported as that agent's error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/agents/a1/")) throw new TypeError("fetch failed");
        return { ok: true, status: 200, statusText: "", json: async () => evalRunRecord({ id: "run-ok" }) };
      }),
    );
    const { result } = renderHook(() => useStartEvalRuns(), { wrapper });

    let outcome!: Awaited<ReturnType<typeof result.current.mutateAsync>>;
    await act(async () => {
      outcome = await result.current.mutateAsync({ agents: agents.slice(0, 2), trials: 1 });
    });

    // The unreachable agent has an error text and no run; the second agent started.
    expect(outcome[0]!.run).toBeNull();
    expect(outcome[0]!.error).toEqual(expect.stringContaining("Cannot reach"));
    expect(outcome[1]).toMatchObject({ error: null, run: { id: "run-ok" } });
  });
});

describe("case mutations refresh the PR findings", () => {
  /** Mounts a findings query (counting its fetches) next to the mutation under test. */
  function useWith<T>(onFetch: () => void, useMutationUnderTest: () => T) {
    useQuery({
      queryKey: ["reviews", "pr-1"],
      queryFn: async () => {
        onFetch();
        return [];
      },
    });
    return useMutationUnderTest();
  }

  it("creating a case refetches the findings (a finding carries its case id)", async () => {
    const onFetch = vi.fn();
    handler = () => ({ body: { id: "case-9", owner_id: "agent-1" } });
    const { result } = renderHook(() => useWith(onFetch, () => useCreateEvalCase("agent-1")), { wrapper });
    await waitFor(() => expect(onFetch).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.mutateAsync({
        name: "n",
        input_diff: "d",
        input_meta: { title: null, body: null },
        expected_output: { type: "must_not_flag", whole_diff: true },
        notes: null,
      });
    });

    // The mutation posted to the agent's case collection.
    expect(calls.some((c) => c.method === "POST" && c.path === "/agents/agent-1/eval-cases")).toBe(true);
    // The findings query was invalidated, so it ran a second time.
    await waitFor(() => expect(onFetch).toHaveBeenCalledTimes(2));
  });

  it("deleting a case refetches the findings and drops the cached case", async () => {
    const onFetch = vi.fn();
    handler = () => ({ body: { ok: true } });
    client.setQueryData(["eval-case", "case-1"], { id: "case-1" });
    const { result } = renderHook(() => useWith(onFetch, () => useDeleteEvalCase()), { wrapper });
    await waitFor(() => expect(onFetch).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.mutateAsync("case-1");
    });

    // DELETE went to the case.
    expect(calls.some((c) => c.method === "DELETE" && c.path === "/eval-cases/case-1")).toBe(true);
    // The deleted case is no longer cached.
    expect(client.getQueryData(["eval-case", "case-1"])).toBeUndefined();
    // The findings were refetched so no finding keeps a dead "View eval case" id.
    await waitFor(() => expect(onFetch).toHaveBeenCalledTimes(2));
  });
});
