import { describe, it, expect } from "vitest";
import { ApiError } from "./api";
import { NO_DATA } from "./format";
import { formatMetric, formatRunTime, progressPercent, formatDeltaPp, evalFieldError, METRICS, MIN_EVAL_TRIALS, MAX_EVAL_TRIALS, DEFAULT_EVAL_TRIALS } from "./eval-format";

describe("formatMetric (AC-077)", () => {
  it("AC-077: a missing metric renders as an em dash, never as 0%", () => {
    // null / undefined / NaN / Infinity are "no value" (denominator 0 → null in the contract).
    expect(formatMetric(null)).toBe("—");
    expect(formatMetric(undefined)).toBe("—");
    expect(formatMetric(Number.NaN)).toBe("—");
    expect(formatMetric(Number.POSITIVE_INFINITY)).toBe("—");
    // The placeholder is the shared no-data character.
    expect(formatMetric(null)).toBe(NO_DATA);
  });

  it("shows a real zero as 0% and rounds a ratio to a whole percent", () => {
    // 0 is a value (everything missed), not "no value".
    expect(formatMetric(0)).toBe("0%");
    // 0.826 → 83 %.
    expect(formatMetric(0.826)).toBe("83%");
    expect(formatMetric(1)).toBe("100%");
  });
});

describe("formatDeltaPp (AC-128)", () => {
  it("signs the delta in percentage points, with a true minus sign for a drop", () => {
    // Up gets "+", down gets U+2212 (not a hyphen), zero has no sign.
    expect(formatDeltaPp(4)).toBe("+4 pt");
    expect(formatDeltaPp(-2)).toBe("−2 pt");
    expect(formatDeltaPp(-2)).not.toContain("-");
    expect(formatDeltaPp(0)).toBe("0 pt");
  });

  it("keeps at most one decimal and treats a rounded-away delta as zero", () => {
    // 3.14159 → one decimal.
    expect(formatDeltaPp(3.14159)).toBe("+3.1 pt");
    // 0.04 rounds to 0.0, which must not render as "+0 pt".
    expect(formatDeltaPp(0.04)).toBe("0 pt");
    expect(formatDeltaPp(-0.04)).toBe("0 pt");
  });

  it("AC-128: no delta at all gives null so the card shows nothing", () => {
    // Missing or non-finite input has no text.
    expect(formatDeltaPp(null)).toBeNull();
    expect(formatDeltaPp(undefined)).toBeNull();
    expect(formatDeltaPp(Number.NaN)).toBeNull();
  });
});

describe("evalFieldError (AC-030)", () => {
  it("AC-030: returns the invalid field named by a rejected save", () => {
    // A 422 carries the field in `details.field`.
    expect(evalFieldError(new ApiError("bad", 422, "validation", { field: "input_diff" }))).toBe("input_diff");
  });

  it("returns null for anything that does not name a field", () => {
    // Not an ApiError, no details, details of another shape, empty field name.
    expect(evalFieldError(new Error("x"))).toBeNull();
    expect(evalFieldError("input_diff")).toBeNull();
    expect(evalFieldError(new ApiError("bad", 500))).toBeNull();
    expect(evalFieldError(new ApiError("bad", 422, "v", "input_diff"))).toBeNull();
    expect(evalFieldError(new ApiError("bad", 422, "v", { field: 3 }))).toBeNull();
    expect(evalFieldError(new ApiError("bad", 422, "v", { field: "" }))).toBeNull();
  });
});

describe("limits", () => {
  it("AC-040: trials run from 1 to 5, preset to 1, and the three scored metrics come in display order", () => {
    // Spec: "a trials choice from 1 to 5 preset to 1".
    expect(MIN_EVAL_TRIALS).toBe(1);
    expect(MAX_EVAL_TRIALS).toBe(5);
    expect(DEFAULT_EVAL_TRIALS).toBe(1);
    expect([...METRICS]).toEqual(["recall", "precision", "citation_accuracy"]);
  });
});

describe("progressPercent", () => {
  it("rounds to a whole percent and stays within 0..100", () => {
    // A third rounds down; more done than planned is capped; no executions planned is 0, not NaN.
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(5, 4)).toBe(100);
    expect(progressPercent(0, 0)).toBe(0);
  });
});

describe("formatRunTime", () => {
  it("returns the raw value when it is not a date", () => {
    // "Invalid Date" must never reach the screen.
    expect(formatRunTime("not-a-date")).toBe("not-a-date");
  });
});
