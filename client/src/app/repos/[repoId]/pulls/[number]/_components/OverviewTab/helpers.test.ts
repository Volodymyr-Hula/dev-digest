import { describe, it, expect } from "vitest";
import { finding } from "@/test/findings";
import { makeReview, makeRun } from "@/test/brief";
import { countBlockers, selectLatestVerdictReview } from "./helpers";

describe("selectLatestVerdictReview", () => {
  it("picks the newest review that has a verdict, regardless of list order, and joins its run row", () => {
    const old = makeReview({ id: "old", run_id: "run-old", verdict: "approve", created_at: "2026-11-01T10:00:00Z" });
    const newest = makeReview({ id: "new", run_id: "run-new", verdict: "request_changes", created_at: "2026-11-20T10:00:00Z" });
    const runs = [makeRun({ run_id: "run-old", cost_usd: 0.01 }), makeRun({ run_id: "run-new", cost_usd: 0.09 })];

    const got = selectLatestVerdictReview([old, newest], runs);
    expect(got?.review.id).toBe("new");
    expect(got?.run?.cost_usd).toBe(0.09);
    expect(selectLatestVerdictReview([newest, old], runs)?.review.id).toBe("new");
  });

  it("ignores a newer review without a verdict (e.g. a summary)", () => {
    const verdict = makeReview({ id: "v", verdict: "approve", created_at: "2026-11-01T10:00:00Z" });
    const summary = makeReview({ id: "s", kind: "summary", verdict: null, created_at: "2026-11-25T10:00:00Z" });
    expect(selectLatestVerdictReview([summary, verdict], [])?.review.id).toBe("v");
  });

  it("returns null when no review carries a verdict, and a null run when the run row is missing", () => {
    expect(selectLatestVerdictReview([], [])).toBeNull();
    expect(selectLatestVerdictReview([makeReview({ verdict: null })], [])).toBeNull();

    const noRun = selectLatestVerdictReview([makeReview({ run_id: "gone" })], [makeRun({ run_id: "other" })]);
    expect(noRun?.review.id).toBe("rev-1");
    expect(noRun?.run).toBeNull();
    expect(selectLatestVerdictReview([makeReview({ run_id: null })], [makeRun()])?.run).toBeNull();
  });

  it("on equal timestamps the earlier entry (the API lists newest first) wins", () => {
    const a = makeReview({ id: "a", created_at: "2026-11-20T10:00:00Z" });
    const b = makeReview({ id: "b", created_at: "2026-11-20T10:00:00Z" });
    expect(selectLatestVerdictReview([a, b], [])?.review.id).toBe("a");
  });
});

describe("countBlockers", () => {
  it("counts open CRITICAL findings only", () => {
    expect(
      countBlockers([
        finding({ id: "1", severity: "CRITICAL" }),
        finding({ id: "2", severity: "CRITICAL", dismissed_at: "2026-11-21T00:00:00Z" }),
        finding({ id: "3", severity: "WARNING" }),
        finding({ id: "4", severity: "CRITICAL", accepted_at: "2026-11-21T00:00:00Z" }),
      ]),
    ).toBe(2);
    expect(countBlockers([])).toBe(0);
  });
});
