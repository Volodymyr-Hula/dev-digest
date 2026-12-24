import { describe, it, expect } from "vitest";
import type { AgentRunEstimate } from "@devdigest/shared";
import { estimateTotals, formatEstimate } from "./run-estimates";

function estimate(
  agent_id: string,
  avg_duration_ms: number | null,
  avg_cost_usd: number | null,
): AgentRunEstimate {
  const sample_size = avg_duration_ms == null && avg_cost_usd == null ? 0 : 10;
  return { agent_id, avg_duration_ms, avg_cost_usd, sample_size };
}

describe("estimateTotals — cost (AC-020)", () => {
  it("adds up the ticked agents only", () => {
    const totals = estimateTotals(
      ["a", "b"],
      [estimate("a", 1000, 0.02), estimate("b", 1000, 0.03), estimate("c", 90_000, 5)],
    );
    expect(totals.costUsd).toBeCloseTo(0.05, 10);
    expect(totals.durationMs).toBe(1000);
    expect(totals.partial).toBe(false);
  });

  it("keeps a real zero cost as known, not as missing", () => {
    const totals = estimateTotals(["a"], [estimate("a", 1000, 0)]);
    expect(totals.costUsd).toBe(0);
    expect(totals.partial).toBe(false);
  });
});

describe("estimateTotals — duration (AC-021: the larger of the longest and the sum / 4)", () => {
  it("is the longest agent when one agent dominates", () => {
    const totals = estimateTotals(
      ["a", "b", "c"],
      [estimate("a", 20_000, 0.01), estimate("b", 2000, 0.01), estimate("c", 2000, 0.01)],
    );
    expect(totals.durationMs).toBe(20_000);
  });

  it("is the sum divided by 4 when more agents than slots queue up", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const totals = estimateTotals(
      ids,
      ids.map((id) => estimate(id, 10_000, 0.01)),
    );
    // 60 s of work over 4 slots.
    expect(totals.durationMs).toBe(15_000);
  });
});

describe("estimateTotals — partial totals (AC-022)", () => {
  it("sums the known estimates and says partial when a ticked agent has none", () => {
    const totals = estimateTotals(
      ["a", "new", "unlisted"],
      [estimate("a", 8000, 0.04), estimate("new", null, null)],
    );
    expect(totals).toEqual({ durationMs: 8000, costUsd: 0.04, partial: true });
  });

  it("is partial when only one of the two numbers of an agent is unknown (unpriced model)", () => {
    const totals = estimateTotals(
      ["a", "unpriced"],
      [estimate("a", 3000, 0.02), estimate("unpriced", 9000, null)],
    );
    expect(totals).toEqual({ durationMs: 9000, costUsd: 0.02, partial: true });
  });

  it("is not partial when the agent without an estimate is not ticked", () => {
    const totals = estimateTotals(["a"], [estimate("a", 3000, 0.02), estimate("new", null, null)]);
    expect(totals.partial).toBe(false);
  });

  it("has no totals, rather than zeros, when no ticked agent has an estimate", () => {
    expect(estimateTotals(["new"], [estimate("new", null, null)])).toEqual({
      durationMs: null,
      costUsd: null,
      partial: true,
    });
  });

  it("has no totals and is not partial when nothing is ticked", () => {
    expect(estimateTotals([], [estimate("a", 3000, 0.02)])).toEqual({
      durationMs: null,
      costUsd: null,
      partial: false,
    });
  });
});

describe("formatEstimate (AC-019)", () => {
  it('shows "—" for each unknown value and a readable text for a known one', () => {
    expect(formatEstimate(null, null)).toEqual({ duration: "—", cost: "—" });
    expect(formatEstimate(undefined, undefined)).toEqual({ duration: "—", cost: "—" });
    expect(formatEstimate(8200, 0.06)).toEqual({ duration: "8.2s", cost: "$0.060" });
    expect(formatEstimate(8200, null)).toEqual({ duration: "8.2s", cost: "—" });
  });
});
