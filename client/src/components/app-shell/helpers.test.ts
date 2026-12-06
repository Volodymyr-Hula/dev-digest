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
