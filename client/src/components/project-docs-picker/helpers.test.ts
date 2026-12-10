import { describe, it, expect } from "vitest";
import type { InheritedDoc, ProjectDoc } from "@devdigest/shared";
// Value import straight from the contract file (not the barrel, whose `.js` specifiers only
// resolve in vitest): this is the source the local LIMITS mirror must stay equal to.
import { PROJECT_CONTEXT_LIMITS as CONTRACT_LIMITS } from "@/vendor/shared/contracts/project-context";
import { PATH_MAX_CHARS, PROJECT_CONTEXT_LIMITS, SERIALIZED_HEADING } from "./constants";
import {
  estimateInjection,
  filterRows,
  middleTruncate,
  movePath,
  orderRows,
  pickerView,
  serializesAs,
  shiftPath,
  togglePath,
} from "./helpers";

const doc = (path: string, tokens = 100, type: ProjectDoc["type"] = "docs"): ProjectDoc => ({ path, type, tokens });
const inh = (path: string, ...skills: string[]): InheritedDoc => ({
  path,
  skills: skills.map((name) => ({ id: `id-${name}`, name })),
});

describe("PROJECT_CONTEXT_LIMITS mirror", () => {
  it("equals the limits of the shared contract", () => {
    expect({ ...PROJECT_CONTEXT_LIMITS }).toEqual({ ...CONTRACT_LIMITS });
  });
});

describe("orderRows", () => {
  const docs = [doc("docs/z.md"), doc("docs/a.md"), doc("specs/m.md", 5, "specs"), doc("docs/b.md")];

  it("lists attached docs first in attachment order, then the rest sorted by path (AC-021)", () => {
    const rows = orderRows(docs, ["specs/m.md", "docs/z.md"]);
    expect(rows.map((r) => r.path)).toEqual(["specs/m.md", "docs/z.md", "docs/a.md", "docs/b.md"]);
    expect(rows.map((r) => r.attached)).toEqual([true, true, false, false]);
    expect(rows[0]).toMatchObject({ type: "specs", tokens: 5, missing: false });
  });

  it("keeps an attached path that is not in the list as a 'missing' row with no type or tokens (AC-031)", () => {
    const rows = orderRows(docs, ["gone/old.md", "docs/a.md"]);
    expect(rows[0]).toEqual({ path: "gone/old.md", type: null, tokens: null, attached: true, missing: true });
    expect(rows[1]).toMatchObject({ path: "docs/a.md", missing: false });
  });

  it("does not flag rows as missing while the list is unknown (not cloned / no repo)", () => {
    const rows = orderRows([], ["docs/a.md"], false);
    expect(rows).toEqual([{ path: "docs/a.md", type: null, tokens: null, attached: true, missing: false }]);
  });

  it("does not reorder or mutate the input list", () => {
    const input = [doc("b.md"), doc("a.md")];
    orderRows(input, []);
    expect(input.map((d) => d.path)).toEqual(["b.md", "a.md"]);
  });
});

describe("filterRows", () => {
  const rows = orderRows([doc("docs/Architecture.md"), doc("specs/auth.md"), doc("insights/db.md")], []);

  it("matches a substring of the path case-insensitively (AC-022)", () => {
    expect(filterRows(rows, "ARCH").map((r) => r.path)).toEqual(["docs/Architecture.md"]);
    expect(filterRows(rows, "specs/").map((r) => r.path)).toEqual(["specs/auth.md"]);
  });

  it("returns every row for an empty query and none for a miss", () => {
    expect(filterRows(rows, "")).toHaveLength(3);
    expect(filterRows(rows, "zzz")).toEqual([]);
  });
});

describe("estimateInjection", () => {
  it("deduplicates a path that is both own and inherited: counted once (AC-029)", () => {
    const docs = [doc("a.md", 300), doc("b.md", 200)];
    const r = estimateInjection(["a.md"], [inh("a.md", "s1"), inh("b.md", "s1", "s2")], docs);
    expect(r).toEqual({ total: 500, truncated: [], skipped: [] });
  });

  it("counts a doc over 8000 tokens as 8000 and reports it truncated (AC-029)", () => {
    const r = estimateInjection(["big.md", "small.md"], [], [doc("big.md", 9000), doc("small.md", 10)]);
    expect(r.total).toBe(8010);
    expect(r.truncated).toEqual(["big.md"]);
    expect(r.skipped).toEqual([]);
  });

  it("skips the doc that would pass 20,000 tokens and still includes a later small one (AC-030)", () => {
    const docs = [doc("a.md", 8000), doc("b.md", 8000), doc("c.md", 8000), doc("d.md", 1000)];
    const r = estimateInjection(["a.md", "b.md", "c.md", "d.md"], [], docs);
    expect(r.skipped).toEqual(["c.md"]);
    expect(r.total).toBe(17000);
  });

  it("includes a doc that lands exactly on the 20,000 budget", () => {
    const docs = [doc("a.md", 8000), doc("b.md", 8000), doc("c.md", 4000), doc("d.md", 1)];
    const r = estimateInjection(["a.md", "b.md", "c.md", "d.md"], [], docs);
    expect(r.total).toBe(20000);
    expect(r.skipped).toEqual(["d.md"]);
  });

  it("injects own paths before inherited ones, so an inherited doc is the one skipped", () => {
    const docs = [doc("own1.md", 8000), doc("own2.md", 8000), doc("skill.md", 8000)];
    const r = estimateInjection(["own1.md", "own2.md"], [inh("skill.md", "s1")], docs);
    expect(r.skipped).toEqual(["skill.md"]);
  });

  it("contributes nothing for a path that is not among the listed docs (missing)", () => {
    const r = estimateInjection(["gone.md", "a.md"], [inh("also-gone.md", "s1")], [doc("a.md", 40)]);
    expect(r).toEqual({ total: 40, truncated: [], skipped: [] });
  });

  it("does not report a skipped doc as truncated", () => {
    const docs = [doc("a.md", 8000), doc("b.md", 8000), doc("c.md", 9000)];
    const r = estimateInjection(["a.md", "b.md", "c.md"], [], docs);
    expect(r.skipped).toEqual(["c.md"]);
    expect(r.truncated).toEqual([]);
  });

  it("is zero for no attachments", () => {
    expect(estimateInjection([], [], [doc("a.md")])).toEqual({ total: 0, truncated: [], skipped: [] });
  });
});

describe("middleTruncate", () => {
  const long = "server/specs/very/deeply/nested/folder/structure/architecture-decisions.md";

  it("leaves a path within the limit unchanged (EC-13)", () => {
    expect(middleTruncate("docs/a.md", 56)).toBe("docs/a.md");
    expect(middleTruncate(long, long.length)).toBe(long);
  });

  it("cuts a long path in the middle, keeping its start and its file name within the limit (EC-13)", () => {
    const out = middleTruncate(long, PATH_MAX_CHARS);
    expect(long.length).toBeGreaterThan(PATH_MAX_CHARS);
    expect(out.length).toBeLessThanOrEqual(PATH_MAX_CHARS);
    expect(out).toContain("…");
    expect(out.startsWith("server/specs/")).toBe(true);
    expect(out.endsWith("architecture-decisions.md")).toBe(true);
    expect(long.startsWith(out.split("…")[0]!)).toBe(true);
    expect(long.endsWith(out.split("…")[1]!)).toBe(true);
  });
});

describe("serializesAs", () => {
  it("is the `## Project context` heading followed by the attached paths in order (AC-054)", () => {
    const out = serializesAs(["docs/b.md", "specs/a.md"]);
    expect(SERIALIZED_HEADING).toBe("## Project context");
    expect(out.split("\n")[0]).toBe("## Project context");
    expect(out.indexOf("docs/b.md")).toBeGreaterThan(out.indexOf("## Project context"));
    expect(out.indexOf("specs/a.md")).toBeGreaterThan(out.indexOf("docs/b.md"));
  });

  it("is only the heading when nothing is attached", () => {
    expect(serializesAs([]).trim()).toBe("## Project context");
  });
});

describe("path list edits", () => {
  it("togglePath appends on attach, removes on detach, and never duplicates", () => {
    expect(togglePath(["a"], "b", true)).toEqual(["a", "b"]);
    expect(togglePath(["a", "b"], "a", false)).toEqual(["b"]);
    expect(togglePath(["a"], "a", true)).toEqual(["a"]);
  });

  it("shiftPath moves one position and is a no-op at the ends (AC-027)", () => {
    const list = ["a", "b", "c"];
    expect(shiftPath(list, "b", 1)).toEqual(["a", "c", "b"]);
    expect(shiftPath(list, "b", -1)).toEqual(["b", "a", "c"]);
    expect(shiftPath(list, "a", -1)).toBe(list);
    expect(shiftPath(list, "c", 1)).toBe(list);
  });

  it("movePath puts the dragged path where the target is (AC-026)", () => {
    expect(movePath(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(movePath(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    const same = ["a", "b"];
    expect(movePath(same, "a", "a")).toBe(same);
    expect(movePath(same, "zzz", "a")).toBe(same);
  });
});

describe("pickerView", () => {
  const base = { repoId: "r1", reposLoading: false, isLoading: false, isError: false };
  const list = (over = {}) => ({ docs: [doc("a.md")], globs: ["**/docs/**/*.md"], truncated: false, ...over });

  it("maps each state to its body (AC-036, AC-037, AC-038, AC-039)", () => {
    expect(pickerView({ ...base, isLoading: true, list: undefined })).toBe("loading");
    expect(pickerView({ ...base, isError: true, list: undefined })).toBe("error");
    expect(pickerView({ ...base, list: list({ docs: [], reason: "not_cloned" as const }) })).toBe("notCloned");
    expect(pickerView({ ...base, list: list({ docs: [] }) })).toBe("noDocs");
    expect(pickerView({ ...base, list: list() })).toBe("list");
  });

  it("shows 'no repo' only after the repos have loaded", () => {
    expect(pickerView({ ...base, repoId: null, reposLoading: true, list: undefined })).toBe("loading");
    expect(pickerView({ ...base, repoId: null, list: undefined })).toBe("noRepo");
  });
});
