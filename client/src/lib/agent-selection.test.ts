import { describe, it, expect } from "vitest";
import { enabledIds, toggleId } from "./agent-selection";

describe("enabledIds (AC-002, AC-016: exactly the enabled agents start ticked)", () => {
  it("returns the ids of the enabled agents in list order and leaves disabled ones out", () => {
    expect(
      enabledIds([
        { id: "a", enabled: true },
        { id: "b", enabled: false },
        { id: "c", enabled: true },
      ]),
    ).toEqual(["a", "c"]);
  });

  it("ticks nothing when there is no enabled agent", () => {
    expect(enabledIds([{ id: "a", enabled: false }])).toEqual([]);
    expect(enabledIds([])).toEqual([]);
  });
});

describe("toggleId", () => {
  it("ticks an unticked id and unticks a ticked one, keeping the others", () => {
    expect(toggleId(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleId(["a", "b", "c"], "b")).toEqual(["a", "c"]);
    expect(toggleId(["a"], "a")).toEqual([]);
  });

  it("returns a new array and leaves the old one as it was, so React sees the change", () => {
    const before = ["a"];
    const added = toggleId(before, "b");
    const removed = toggleId(before, "a");
    expect(added).not.toBe(before);
    expect(removed).not.toBe(before);
    expect(before).toEqual(["a"]);
  });
});
