import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// Skill cases run with no tools, so each prompt inlines the source file the tests are for.
const ask = (file: string) =>
  `Write vitest unit tests for the code below. Reply with the complete test file in one ts code block.\n\n` +
  "```ts\n" + fx(file) + "```";

export const cases: SkillCase[] = [
  {
    name: "time-dependent function gets a fixed clock and cleanup",
    kind: "quality",
    prompt: ask("stale-review.ts"),
    practices: [
      "Calls vi.useFakeTimers() and sets a fixed date with vi.setSystemTime(...)",
      "Restores real timers in afterEach with vi.useRealTimers()",
      "Does not mock or stub isReviewStale itself",
      "Has a one-line comment that states the expected behaviour directly before each expect(...) assertion",
    ],
    threshold: 0.75,
  },
  {
    name: "LLM seam is faked at the interface and asserted by structure",
    kind: "quality",
    prompt: ask("summarize-diff.ts"),
    practices: [
      "Passes a fake object implementing LLMProvider into summarizeDiff instead of using vi.mock() on a module",
      "Checks the result with toMatchObject or expect.any(...) and does not use toMatchSnapshot or toMatchInlineSnapshot",
      "Does not compare generatedAt with an exact value unless the clock is fixed with vi.useFakeTimers()",
      "Covers the error path: an empty diff throws",
      "Has a one-line comment that states the expected behaviour directly before each expect(...) assertion",
    ],
    threshold: 0.75,
  },
];
