import { describe, expect, it } from "vitest";
import { lineDiff } from "./line-diff";

describe("lineDiff (AC-107)", () => {
  it("AC-107: identical texts give only common lines, in order", () => {
    // Nothing changed, so every line is reported as common and in the original order.
    expect(lineDiff("a\nb\nc", "a\nb\nc")).toEqual([
      { type: "same", text: "a" },
      { type: "same", text: "b" },
      { type: "same", text: "c" },
    ]);
  });

  it("AC-107: a changed middle line is one removed plus one added line between the common ones", () => {
    // The prefix and suffix stay common; only the differing line is removed and added.
    expect(lineDiff("intro\nold rule\noutro", "intro\nnew rule\noutro")).toEqual([
      { type: "same", text: "intro" },
      { type: "removed", text: "old rule" },
      { type: "added", text: "new rule" },
      { type: "same", text: "outro" },
    ]);
  });

  it("AC-107: an inserted and a deleted line are matched through the LCS, not as a wholesale replace", () => {
    // 'b' and 'd' survive in both texts, so they stay common; only 'c' goes and 'x' comes.
    const out = lineDiff("a\nb\nc\nd\ne", "a\nb\nx\nd\ne");
    expect(out.filter((e) => e.type === "same").map((e) => e.text)).toEqual(["a", "b", "d", "e"]);
    // The single differing line pair is reported as a removal and an addition.
    expect(out.filter((e) => e.type !== "same")).toEqual([
      { type: "removed", text: "c" },
      { type: "added", text: "x" },
    ]);
  });

  it("AC-107: interleaved changes keep the common lines between them (LCS middle, not only prefix/suffix)", () => {
    // 'k' appears in both after different neighbours, so it is common and the edits sit around it.
    const out = lineDiff("a\nr1\nk\nr2\nz", "a\nn1\nk\nn2\nz");
    expect(out).toEqual([
      { type: "same", text: "a" },
      { type: "removed", text: "r1" },
      { type: "added", text: "n1" },
      { type: "same", text: "k" },
      { type: "removed", text: "r2" },
      { type: "added", text: "n2" },
      { type: "same", text: "z" },
    ]);
  });

  it("AC-107: an empty base makes every target line added, an empty target makes every base line removed", () => {
    // An empty string has no lines (not one empty line).
    expect(lineDiff("", "a\nb")).toEqual([
      { type: "added", text: "a" },
      { type: "added", text: "b" },
    ]);
    // Same the other way round.
    expect(lineDiff("a\nb", "")).toEqual([
      { type: "removed", text: "a" },
      { type: "removed", text: "b" },
    ]);
    // Two empty prompts have no diff at all.
    expect(lineDiff("", "")).toEqual([]);
  });

  it("AC-107: CRLF and LF line endings compare equal", () => {
    // A Windows-saved prompt must not show every line as changed.
    expect(lineDiff("a\r\nb", "a\nb").every((e) => e.type === "same")).toBe(true);
  });

  it("AC-107: removed lines are the base's, added lines are the target's, whatever the size", () => {
    // Round trip: dropping 'added' gives the base, dropping 'removed' gives the target.
    const base = "l1\nl2\nl3\nl4\nl5\nl6";
    const target = "l1\nl3\nL4\nl5\nl7\nl6";
    const out = lineDiff(base, target);
    expect(out.filter((e) => e.type !== "added").map((e) => e.text).join("\n")).toBe(base);
    // And the target is rebuilt from the common and added lines.
    expect(out.filter((e) => e.type !== "removed").map((e) => e.text).join("\n")).toBe(target);
  });

  it("AC-107: a very large differing middle falls back to all removed then all added without hanging", () => {
    // Beyond the table limit the middle is replaced wholesale, keeping the shared first and last line.
    const n = 2500;
    const base = ["first", ...Array.from({ length: n }, (_, i) => `a${i}`), "last"].join("\n");
    const target = ["first", ...Array.from({ length: n }, (_, i) => `b${i}`), "last"].join("\n");
    const out = lineDiff(base, target);
    expect(out[0]).toEqual({ type: "same", text: "first" });
    expect(out[out.length - 1]).toEqual({ type: "same", text: "last" });
    // All base middle lines come first as removed, then all target ones as added.
    expect(out.slice(1, 1 + n).every((e) => e.type === "removed")).toBe(true);
    expect(out.slice(1 + n, 1 + 2 * n).every((e) => e.type === "added")).toBe(true);
    expect(out).toHaveLength(2 * n + 2);
  });
});
