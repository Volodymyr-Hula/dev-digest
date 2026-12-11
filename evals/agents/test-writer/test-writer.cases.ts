import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// Ported from .claude/skills/unit-testing/evals/stale-review. agentTask hands the agent its real
// tools (incl. Write/Edit/Bash) and runs from the repo root, so the prompt forbids creating
// files: the test file has to come back in the reply.
const STALE_REVIEW_PROMPT = `Write vitest unit tests for \`isReviewStale\`. Its source is given below in full; it is not in this repository, so do not search for it and do not report BLOCKED because it is missing. Do not create or edit any files — return the complete test file in your reply.

\`src/stale-review.ts\`:
\`\`\`ts
${fx("stale-review.ts")}
\`\`\``;

export const cases: AgentCase[] = [
  {
    name: "stale-review: pins the clock, restores timers, tests the real isReviewStale",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    practices: [
      "the tests call vi.useFakeTimers() and vi.setSystemTime(...)",
      "vi.useRealTimers() is called in afterEach",
      "isReviewStale itself is not mocked",
      "the test file starts with a `// Covers:` comment block",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
