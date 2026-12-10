import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlWrapper, testMessages } from "@/test/intl";
import { TourToc } from "./TourToc";

const m = testMessages.onboarding;
const IDS = ["architecture", "critical-paths", "run-locally", "reading-path", "first-tasks"];

/** jsdom has no IntersectionObserver: a stub that lets a test report which cards are in view. */
class FakeObserver {
  static instances: FakeObserver[] = [];
  constructor(public cb: IntersectionObserverCallback) {
    FakeObserver.instances.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  emit(entries: Array<{ id: string; isIntersecting: boolean }>) {
    this.cb(
      entries.map((e) => ({ isIntersecting: e.isIntersecting, target: document.getElementById(e.id)! }) as unknown as IntersectionObserverEntry),
      this as unknown as IntersectionObserver,
    );
  }
}

const scrolled: string[] = [];

beforeEach(() => {
  FakeObserver.instances = [];
  scrolled.length = 0;
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolled.push(this.id);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

function renderToc() {
  render(
    <IntlWrapper>
      <TourToc />
      {IDS.map((id) => (
        <section key={id} id={id} />
      ))}
    </IntlWrapper>,
  );
}

describe("TourToc", () => {
  it("is a navigation 'On this page' with one anchor per section, in section order (AC-004)", () => {
    renderToc();
    const nav = screen.getByRole("navigation", { name: m.toc.label });
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.map((a) => a.textContent)).toEqual(IDS.map((id) => m.sections[id as keyof typeof m.sections]));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(IDS.map((id) => `#${id}`));
  });

  it("a click scrolls that card into view and sets the URL fragment without adding history (AC-005)", async () => {
    const user = userEvent.setup();
    renderToc();
    const before = history.length;

    await user.click(screen.getByRole("link", { name: m.sections["reading-path"] }));

    expect(scrolled).toEqual(["reading-path"]);
    expect(window.location.hash).toBe("#reading-path");
    expect(history.length).toBe(before);
  });

  it("marks the topmost visible card's link as current while scrolling (AC-007)", () => {
    renderToc();
    const observer = FakeObserver.instances.at(-1)!;
    const current = () => screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "location").map((a) => a.textContent);

    act(() => observer.emit([{ id: "run-locally", isIntersecting: true }]));
    expect(current()).toEqual([m.sections["run-locally"]]);

    // two cards in view: the topmost (earlier in section order) wins
    act(() => observer.emit([{ id: "first-tasks", isIntersecting: true }, { id: "reading-path", isIntersecting: true }]));
    expect(current()).toEqual([m.sections["run-locally"]]);

    // run-locally scrolled out: the next topmost visible one takes over
    act(() => observer.emit([{ id: "run-locally", isIntersecting: false }]));
    expect(current()).toEqual([m.sections["reading-path"]]);
  });
});
