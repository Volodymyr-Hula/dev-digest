import { describe, it, expect } from "vitest";
import { NAV, resolveHref } from "@devdigest/ui";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor", () => {
  it("marks the Onboarding Tour item for the repo-scoped tour page,", () => {
    expect(activeKeyFor("/repos/r1/onboarding-tour")).toBe("onboarding-tour");
    expect(activeKeyFor("/repos/r1/onboarding-tour/")).toBe("onboarding-tour");
  });

  it("does not mark it for the add-repository screen /onboarding (AC-092)", () => {
    expect(activeKeyFor("/onboarding")).not.toBe("onboarding-tour");
    expect(activeKeyFor("/onboarding")).toBe("");
    expect(activeKeyFor("/repos/r1/onboarding")).not.toBe("onboarding-tour");
    expect(activeKeyFor("/repos/r1/onboarding-tourist")).not.toBe("onboarding-tour");
  });

  it("keeps the existing keys", () => {
    expect(activeKeyFor("/repos/r1/pulls/12")).toBe("pulls");
    expect(activeKeyFor("/repos/r1/conventions")).toBe("conventions");
    expect(activeKeyFor("/settings/models")).toBe("settings");
    expect(activeKeyFor("/skills")).toBe("skills");
  });
});

describe("sidebar entry for the Onboarding Tour (AC-090, AC-091)", () => {
  it("is listed in WORKSPACE right after Pull Requests, links to the repo's tour page and is the key the active matcher returns", () => {
    const workspace = NAV.find((g) => g.section === "WORKSPACE")!;
    const labels = workspace.items.map((i) => i.label);
    expect(labels.indexOf("Onboarding Tour")).toBe(labels.indexOf("Pull Requests") + 1);

    const item = workspace.items.find((i) => i.label === "Onboarding Tour")!;
    const href = resolveHref(item.href, "r1");
    expect(href).toBe("/repos/r1/onboarding-tour");
    // clicking the item lands on a path the matcher maps back to that same item
    expect(activeKeyFor(href)).toBe(item.key);
  });
});

describe("sidebar entry for the Eval Dashboard (AC-130)", () => {
  it("is listed in the SKILLS LAB section as \"Eval Dashboard\", links to /eval and is the key the active matcher returns", () => {
    const lab = NAV.find((g) => g.section === "SKILLS LAB")!;
    const item = lab.items.find((i) => i.label === "Eval Dashboard");

    // The item exists in the Skills Lab section and not in another one.
    expect(item).toBeDefined();
    expect(NAV.filter((g) => g.items.some((i) => i.label === "Eval Dashboard")).map((g) => g.section)).toEqual(["SKILLS LAB"]);
    // It is a workspace-level page: its link needs no repository.
    expect(resolveHref(item!.href, "r1")).toBe("/eval");
    // Clicking it lands on a path the matcher maps back to the same item.
    expect(activeKeyFor("/eval")).toBe(item!.key);
  });

  it("keeps the item active on an agent's dashboard page and does not steal other pages", () => {
    // /eval/<agentId> is a child of the dashboard.
    expect(activeKeyFor("/eval/agent-1")).toBe("eval");
    // The agent editor (with its Evals tab) stays under Agents.
    expect(activeKeyFor("/agents/agent-1")).toBe("agents");
    expect(activeKeyFor("/repos/r1/pulls/12")).toBe("pulls");
  });
});

describe("sidebar entry for Project Context", () => {
  it("is listed in WORKSPACE, links to the repo's context page and is the key the active matcher returns", () => {
    const item = NAV.find((g) => g.section === "WORKSPACE")!.items.find((i) => i.label === "Project Context")!;
    const href = resolveHref(item.href, "r1");
    // Clicking the item lands on a path the matcher maps back to the same item.
    expect(href).toBe("/repos/r1/context");
    expect(activeKeyFor(href)).toBe(item.key);
  });
});

describe("sidebar entry for Multi-Agent Review (AC-012)", () => {
  const groupsWithItem = () =>
    NAV.filter((g) => g.items.some((i) => i.label === "Multi-Agent Review")).map((g) => g.section);

  it("is listed once, in the GLOBAL group, and leads to the Configure run screen of the active repo", () => {
    expect(groupsWithItem()).toEqual(["GLOBAL"]);
    const item = NAV.find((g) => g.section === "GLOBAL")!.items.find((i) => i.label === "Multi-Agent Review")!;

    expect(resolveHref(item.href, "r1")).toBe("/repos/r1/multi-agent");
    expect(resolveHref(item.href, "r2")).toBe("/repos/r2/multi-agent");
    expect(activeKeyFor("/repos/r1/multi-agent")).toBe(item.key);
  });

  it("stays active on a run's results page and is not marked on other pages of the repo", () => {
    const item = NAV.find((g) => g.section === "GLOBAL")!.items.find((i) => i.label === "Multi-Agent Review")!;

    expect(activeKeyFor("/repos/r1/multi-agent/run-1")).toBe(item.key);
    expect(activeKeyFor("/repos/r1/pulls/12")).not.toBe(item.key);
    expect(activeKeyFor("/agents")).not.toBe(item.key);
describe("sidebar entry for CI Runs", () => {
  it("is a \"CI Runs\" item that opens /ci-runs without a repository and is marked active there (AC-080)", () => {
    const item = NAV.flatMap((g) => g.items).find((i) => i.label === "CI Runs");

    // The sidebar has the item.
    expect(item).toBeDefined();
    // It opens the CI Runs page, with or without an active repository.
    expect(resolveHref(item!.href, null)).toBe("/ci-runs");
    // On that page the matcher marks the same item.
    expect(activeKeyFor("/ci-runs")).toBe(item!.key);
  });
});
