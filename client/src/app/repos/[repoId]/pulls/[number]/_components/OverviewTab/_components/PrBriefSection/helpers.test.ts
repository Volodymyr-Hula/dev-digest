import { describe, it, expect } from "vitest";
import { formatRef, parseFileRef, sha7 } from "./helpers";

describe("parseFileRef", () => {
  it("splits `path`, `path:line` and `path:start-end`; a range opens at its first line", () => {
    expect(parseFileRef("src/a.ts")).toEqual({ path: "src/a.ts", line: null, endLine: null });
    expect(parseFileRef("src/a.ts:12")).toEqual({ path: "src/a.ts", line: 12, endLine: null });
    expect(parseFileRef("src/a.ts:12-18")).toEqual({ path: "src/a.ts", line: 12, endLine: 18 });
  });

  it("treats a non-numeric suffix as part of the path and keeps colons that are not a line suffix", () => {
    expect(parseFileRef("src/a.ts:abc")).toEqual({ path: "src/a.ts:abc", line: null, endLine: null });
    expect(parseFileRef("C:/repo/a.ts:7")).toEqual({ path: "C:/repo/a.ts", line: 7, endLine: null });
  });

  it("round-trips through formatRef", () => {
    for (const ref of ["src/a.ts", "src/a.ts:12", "src/a.ts:12-18"]) {
      expect(formatRef(parseFileRef(ref))).toBe(ref);
    }
  });
});

describe("sha7", () => {
  it("keeps the first seven characters and leaves a shorter sha whole", () => {
    expect(sha7("abc1234def5678")).toBe("abc1234");
    expect(sha7("abc")).toBe("abc");
  });
});
