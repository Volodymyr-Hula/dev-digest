<!-- workflow-retro -->
# Retro — <spec title>

Spec: `<specs-dir>/<slug>.md` · Ledger: `<specs-dir>/<slug>.ledger.jsonl` · Generated: <YYYY-MM-DD>
Span: <first ts> → <last ts> · Sessions: <n> · Stage runs: <n> · Tokens in/out: <n>/<n> · Commits: <first head>…<last head>

## Summary

<3–5 sentences: did the feature go through every stage, where the time and tokens went, the one change to the workflow that would have helped most.>

## Timeline

| # | Session | Branch | Start | Duration | Stages | User prompts | Shared with |
|---|---------|--------|-------|----------|--------|--------------|-------------|
| 1 | `<session id, first 8>` | `<branch>` | <ts> | <h:mm> | spec, plan | <n> | <other slugs or —> |

Gaps between sessions: <list gaps over 1 h, or "none over 1 h">.

## Stages

| Stage | Runs | Actor | Outcome | Assistant msgs | Duration | Tokens out | Notes |
|-------|------|-------|---------|----------------|----------|------------|-------|
| spec | <n> | main | — | — | <h:mm> | — | <edits> |
| plan | <n> | implementation-planner | <status / turn limit> | <n> | <h:mm> | <n> | |
| implement | | implementer | | | | | |
| test | | test-writer | | | | | |
| docs | | doc-writer | | | | | |
| review | | plan-verifier / architecture-reviewer / security-reviewer | <verdicts> | | | | |
| pr-self-review | | pr-self-review | <PASS/BLOCK> | | | | |

Missing stages: <list or "none">. Re-runs: <stage × n or "none">. Backward steps: <n>.

## What went wrong

<One entry per finding, most costly first. "None" with one line why when the run was clean.>

### F-01 <one-line finding>

- **Evidence:** <digest field and value; transcript `file:line` for excerpts read>
- **Cost:** <time, tokens, re-runs or user prompts it caused>
- **Cause:** <the mechanism, or "unverified: <hypothesis>">

## Proposed changes

<Report only; nothing here is applied. One row per change, tied to a finding.>

| # | Finding | Target file | Change | Expected effect |
|---|---------|-------------|--------|-----------------|
| P-01 | F-01 | `.claude/agents/<agent>.md` | <concrete edit> | <what it prevents> |

## Insight candidates

<For the `engineering-insights` wrap-up; ≤ 3, each in its entry format, or "None".>

## Data gaps

- Expired transcripts: <session ids or "none">
- Pointer-attributed ledger lines: <n> (<stages>) — check these belong to this feature
- Subagent transcripts not found: <agent ids or "none">
