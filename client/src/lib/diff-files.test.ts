import { describe, it, expect } from "vitest";
import { diffFiles } from "./diff-files";

describe("diffFiles (AC-022, AC-027)", () => {
  it("AC-022: lists the new-side path of every file of a `diff --git` diff, in order, without the b/ prefix", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,1 +1,2 @@",
      " x",
      "+y",
      "diff --git a/src/b.ts b/src/b.ts",
      "--- a/src/b.ts",
      "+++ b/src/b.ts",
      "@@ -1,1 +1,1 @@",
      "-old",
      "+new",
    ].join("\n");

    // Two files, in order of appearance.
    expect(diffFiles(diff)).toEqual(["src/a.ts", "src/b.ts"]);
  });

  it("AC-027: recognises every file of a multi-file diff that has only ---/+++ headers (no `diff --git`)", () => {
    const diff = [
      "--- a/src/one.ts",
      "+++ b/src/one.ts",
      "@@ -1,1 +1,2 @@",
      " keep",
      "+added",
      "--- a/src/two.ts",
      "+++ b/src/two.ts",
      "@@ -3,1 +3,2 @@",
      " keep",
      "+added",
    ].join("\n");

    // EC-07: both files are found, not only the first.
    expect(diffFiles(diff)).toEqual(["src/one.ts", "src/two.ts"]);
  });

  it("AC-027: a hand-written hunk whose line counts are too big still lets the next file's header start a new file", () => {
    const diff = [
      "--- a/src/one.ts",
      "+++ b/src/one.ts",
      "@@ -1,9 +1,9 @@",
      " only one line really",
      "--- a/src/two.ts",
      "+++ b/src/two.ts",
      "@@ -1,1 +1,2 @@",
      " keep",
      "+added",
    ].join("\n");

    // The wrong count of the first hunk must not swallow the second file.
    expect(diffFiles(diff)).toEqual(["src/one.ts", "src/two.ts"]);
  });

  it("does not take an added or deleted line that looks like a header for a file", () => {
    const diff = [
      "--- a/src/real.md",
      "+++ b/src/real.md",
      "@@ -1,2 +1,2 @@",
      "--- not a header, a deleted line",
      "+++ not/a/file.ts",
    ].join("\n");

    // Only the real header names a file; the two body lines are counted by the hunk header.
    expect(diffFiles(diff)).toEqual(["src/real.md"]);
  });

  it("strips a trailing tab timestamp, accepts CRLF and lists a path once", () => {
    const diff = [
      "--- a/src/a.ts\t2026-12-01 10:00:00",
      "+++ b/src/a.ts\t2026-12-01 10:00:01",
      "@@ -1,1 +1,2 @@",
      " x",
      "+y",
      "diff --git a/src/a.ts b/src/a.ts",
      "+++ b/src/a.ts",
    ].join("\r\n");

    // Timestamp removed, duplicate path collapsed.
    expect(diffFiles(diff)).toEqual(["src/a.ts"]);
  });

  it("EC-06: a pure delete (+++ /dev/null) and text that is not a diff name no file", () => {
    const del = ["--- a/src/gone.ts", "+++ /dev/null", "@@ -1,1 +0,0 @@", "-bye"].join("\n");

    // A deleted file has no new side; plain prose has no headers at all; empty input is empty.
    expect(diffFiles(del)).toEqual([]);
    expect(diffFiles("just some text\nwith lines")).toEqual([]);
    expect(diffFiles("")).toEqual([]);
  });

  it("keeps a path without a b/ prefix as written", () => {
    const diff = ["--- src/plain.ts", "+++ src/plain.ts", "@@ -1,1 +1,2 @@", " x", "+y"].join("\n");

    // Nothing to strip.
    expect(diffFiles(diff)).toEqual(["src/plain.ts"]);
  });
});
