import { describe, it, expect } from "vitest";
import { tourFixture } from "@/test/onboarding";
import { onboardingFileName, toOnboardingMarkdown } from "./onboarding-markdown";

/** Spec SPEC-02 C-05 (Markdown export) and AC-082 / EC-15 (download file name). */
describe("toOnboardingMarkdown", () => {
  it("writes the repo heading, the five sections in order, every item and a footer with sha and date", () => {
    const tour = tourFixture({ meta: { generated_at: "2026-12-06T10:00:00.000Z" } });
    const md = toOnboardingMarkdown(tour, "acme/payments-api");

    const headings = md.split("\n").filter((l) => l.startsWith("#"));
    expect(headings).toEqual([
      "# Onboarding for acme/payments-api",
      "## Architecture overview",
      "## Critical paths",
      "## How to run locally",
      "## Guided reading path",
      "## First tasks",
    ]);

    // architecture: summary first, then the diagram in a mermaid block
    expect(md.indexOf(tour.architecture.summary)).toBeLessThan(md.indexOf("```mermaid"));
    expect(md).toContain("```mermaid\nflowchart TD");
    // critical paths: bullets `path` — reason
    expect(md).toContain("- `server/src/app.ts` — Builds the Fastify app");
    // run steps: numbered, command in a fenced block, with its source
    expect(md).toContain("pnpm install");
    expect(md).toContain("source: `package.json`");
    // reading path: numbered in order
    expect(md).toContain("1. `README.md` — Product overview");
    expect(md).toContain("2. `server/src/app.ts` — Entry point of the API");
    // first tasks: bullets with their paths
    expect(md).toContain("- **Tidy the nav** — Pure UI change (`client/src/vendor/ui/nav.ts`, `client/src/components/app-shell/helpers.ts`)");
    // footer: short sha and generation date
    expect(md).toContain("abcdef1");
    expect(md).not.toContain(tour.meta.indexed_sha!);
    expect(md.trimEnd().split("\n").pop()).toContain("2026-12-06T10:00:00.000Z");
    expect(md.endsWith("\n")).toBe(true);
  });

  it("omits the mermaid block when the tour has no diagram", () => {
    const tour = tourFixture({ architecture: { summary: "Just text.", diagram: null } });
    const md = toOnboardingMarkdown(tour, "acme/payments-api");
    expect(md).not.toContain("```mermaid");
    expect(md).toContain("Just text.");
  });

  it("says a section is empty instead of leaving a bare heading, and survives an unknown sha", () => {
    const tour = tourFixture({ critical_paths: [], run_steps: [], meta: { indexed_sha: null } });
    const md = toOnboardingMarkdown(tour, "acme/payments-api");
    const critical = md.slice(md.indexOf("## Critical paths"), md.indexOf("## How to run locally"));
    expect(critical).toMatch(/Nothing grounded/);
    expect(md).toContain("## Guided reading path");
    expect(md).toContain("unknown");
  });

  it("keeps a command that contains backticks inside a fence that cannot be closed early", () => {
    const tour = tourFixture({ run_steps: [{ command: "echo ```hi```", source_path: "README.md" }] });
    const md = toOnboardingMarkdown(tour, "acme/payments-api");
    const run = md.slice(md.indexOf("## How to run locally"), md.indexOf("## Guided reading path"));
    expect(run).toContain("echo ```hi```");
    // the fence around it is longer than the longest backtick run inside
    expect(run).toMatch(/^\s*`{4,}$/m);
  });
});

describe("onboardingFileName", () => {
  it("replaces every character outside letters, digits, '.', '_' and '-' with '-'", () => {
    expect(onboardingFileName("acme/wéb app")).toBe("ONBOARDING-acme-w-b-app.md");
  });

  it("flattens the owner/name slash and keeps dots, underscores and dashes", () => {
    expect(onboardingFileName("acme/payments-api")).toBe("ONBOARDING-acme-payments-api.md");
    expect(onboardingFileName("a_b/c.d")).toBe("ONBOARDING-a_b-c.d.md");
  });
});
