import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// Ported from .claude/skills/unit-testing/evals/stale-review. agentTask strips Write/Edit/Bash, so
// the test file has to come back in the reply. The agent's output contract is one JSON block with no
// field for file content, so the prompt names one; without it the agent may return no code at all.
const STALE_REVIEW_PROMPT = `Write vitest unit tests for \`isReviewStale\`. Its source is given below in full; it is not in this repository, so do not search for it and do not report BLOCKED because it is missing. Do not create or edit any files. Reply with your usual JSON block plus one extra top-level string field, \`test_file_content\`, that holds the complete source of the test file. The field is required: the code in it is what gets reviewed.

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
      "a test checks the boundary: an open review created exactly STALE_AFTER_DAYS (7) days ago is stale",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
