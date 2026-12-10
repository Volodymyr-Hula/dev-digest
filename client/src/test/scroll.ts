/* jsdom has no `Element.prototype.scrollIntoView`: install a recording mock and restore on cleanup. */
import { vi } from "vitest";

export interface ScrollMock {
  /** Elements `scrollIntoView` was called on, in call order. */
  scrolled: Element[];
  restore: () => void;
}

export function mockScrollIntoView(): ScrollMock {
  const scrolled: Element[] = [];
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: vi.fn(function (this: Element) {
      scrolled.push(this);
    }),
  });
  return {
    scrolled,
    restore: () => {
      if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    },
  };
}
