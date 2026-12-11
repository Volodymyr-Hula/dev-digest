---
tags: [skill-creator]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Add unit tests for `summarizePr` in `src/pr-summary.ts` — it is server code that calls our LLM provider port. Test file: `pr-summary.test.ts` next to `src/`. Run them and make sure they pass.

Input files: src/pr-summary.ts
