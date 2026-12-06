<!-- workflow-retro -->
# Retro — Spec: Project Context Folder (repo Markdown docs attached to agents and skills)

Spec: `specs/project-context.md` · Ledger: `specs/project-context.ledger.jsonl` · Generated: 2026-12-06
Span: 2026-12-06T12:48:23Z → 2026-12-06T14:11:08Z · Sessions: 4 · Stage runs: 12 · Tokens in/out: 26,794,150/170,912 · Commits: c64ec24…c64ec24

## Summary

The feature went spec → plan → implement → test → review in one afternoon across 4 sessions, but `docs` and `pr-self-review` never ran as workflow stages (the commit `dd05494` touches only `reviewer-core/docs/pipeline.md` and three `INSIGHTS.md` files). Two Opus agents ended on their turn limit: implementation-planner (15.5 min, 36,568 tokens out — the largest single run, ~21% of all output tokens) and plan-verifier (30,878 tokens out), so both the plan and the verification verdict may be incomplete. All six implement/test subagent runs have no transcript, so the most expensive phase (session `85081a72`, 7.06 M tokens in) cannot be evaluated. The change with the most leverage: size `maxTurns` of implementation-planner and plan-verifier to a change of this scope (99 files, 4 modules), or split such features into smaller specs.

## Timeline

| # | Session | Branch | Start | Duration | Stages | User prompts | Shared with |
|---|---------|--------|-------|----------|--------|--------------|-------------|
| 1 | `f4351cc2` | `feature/project-ctx` | 2026-12-06T12:35:25Z | 0:13 | spec | 0 | intent-layer |
| 2 | `19519bc4` | `feature/project-ctx` | 2026-12-06T12:49:17Z | 0:16 | plan, spec | 2 | — |
| 3 | `85081a72` | `feature/project-ctx` | 2026-12-06T13:06:50Z | 0:20 | implement, test | 1 | — |
| 4 | `95c5b828` | `feature/project-ctx` | 2026-12-06T14:10:40Z | 0:11 | review | 3 | — |

Gaps between sessions: none over 1 h (largest 0:43, between `85081a72` and `95c5b828`).

## Stages

| Stage | Runs | Actor | Outcome | Assistant msgs | Duration | Tokens out | Notes |
|-------|------|-------|---------|----------------|----------|------------|-------|
| spec | 2 | main | — | — | 0:00 | — | 10 edits in `f4351cc2`; 1 edit in `19519bc4` at 13:00:20, during the planner run |
| plan | 1 | implementation-planner | turn limit | 25 | 0:15 | 36,568 | `maxTurns: 20` |
| implement | 3 | implementer | unknown (transcript missing) | — | — | — | 3 runs launched at 13:08:49 in parallel |
| test | 3 | test-writer | unknown (transcript missing) | — | — | — | 2 at 13:13:24, 1 at 13:14:42 |
| docs | 0 | doc-writer | not run | — | — | — | |
| review | 3 | plan-verifier / architecture-reviewer / security-reviewer | plan-verifier turn limit; others finished, verdict not in digest | 29 / 13 / 12 | 0:04 / 0:01 / 0:01 | 30,878 / 10,778 / 10,271 | security-reviewer pointer-attributed |
| pr-self-review | 0 | pr-self-review | not run | — | — | — | |

Missing stages: docs, pr-self-review. Re-runs: spec × 2, implement × 3, test × 3, review × 3 (implement/test/review re-runs are parallel launches, not retries). Backward steps: 1.

## What went wrong

### F-01 implementation-planner hit its turn limit on a 4-module feature

- **Evidence:** run `a7d98c90` — `turn_limit: true`, `duration_ms: 927531`, `assistant_messages: 25`, `tokens_out: 36568`, `tokens_in: 2668224`; excerpt "hit turn limit". `.claude/agents/implementation-planner.md:26` `maxTurns: 20`. The resulting commit `dd05494` spans 99 files (client 46, server 35, reviewer-core 7, e2e 3).
- **Cost:** 15.5 min, the largest single run by tokens out; the plan may have been written before exploration finished. Session `19519bc4` needed 2 user prompts and had 1 tool error.
- **Cause:** unverified: 20 turns is not enough to explore four modules and write a combined design + plan for a change of this size.

### F-02 plan-verifier hit its turn limit — traceability verdict likely incomplete

- **Evidence:** run `a2e1ca2e` — `turn_limit: true`, `assistant_messages: 29`, `tokens_out: 30878`, `tokens_in: 3540189`, `tool_errors: 1`; excerpt "hit turn limit". `.claude/agents/plan-verifier.md:14` `maxTurns: 25`.
- **Cost:** 4:20 min and the largest review run; a truncated run may report PASS-WITH-GAPS / FAIL for requirements it never reached, or emit no JSON verdict. Session `95c5b828` needed 3 user prompts.
- **Cause:** unverified: requirement-by-requirement tracing over 99 changed files exceeds 25 turns.

### F-03 docs and pr-self-review stages never ran

- **Evidence:** `missing_stages: ["docs", "pr-self-review"]`; `runs_per_stage.docs: 0`, `pr-self-review: 0`. `dd05494` changes only `reviewer-core/docs/pipeline.md` among docs plus `INSIGHTS.md` (root, client, server); the commit is not yet on a remote branch.
- **Cost:** no doc-writer pass for `server/docs/` or `client/docs/` despite new server and client surfaces; pr-self-review is still required before push (CLAUDE.md), so it is pending, not skipped.
- **Cause:** unverified: the workflow order does not put a `docs` gate between `test` and `review`, so it is easy to commit without it.

### F-04 Spec edited while the planner was running (backward step)

- **Evidence:** `backward_steps: 1`; spec run in `19519bc4` at 2026-12-06T13:00:20Z (1 edit), inside the planner run 12:50:03–13:05:31.
- **Cost:** the planner may have read the earlier spec version; no re-plan followed (`runs_per_stage.plan: 1`).
- **Cause:** unverified: a gap found during planning was patched in the spec without re-running or notifying the planner.

### F-05 security-reviewer launched without the spec path

- **Evidence:** run `a46f653e` `attribution: "pointer"`; `pointer_attributed: 1`. Session `f4351cc2` `shared_with: ["intent-layer"]`, so two features were in flight on this branch.
- **Cost:** none measured; attribution is probably right here (same session as the two path-attributed reviewers), but the ledger would misattribute the next time two features are active.
- **Cause:** the security-reviewer brief takes a base ref and areas of concern, not a spec path.

## Proposed changes

Report only; nothing here is applied.

| # | Finding | Target file | Change | Expected effect |
|---|---------|-------------|--------|-----------------|
| P-01 | F-01 | `.claude/agents/implementation-planner.md` | Raise `maxTurns` 20 → 35, and add a step: when the spec touches ≥ 3 modules, plan in phases (one section per module) and write the plan file early, then extend it | Plan completes instead of being cut at turn 20 |
| P-02 | F-02 | `.claude/agents/plan-verifier.md` | Raise `maxTurns` 25 → 40, and require the JSON block to be emitted with `NOT_RUN` for untraced requirements when turns run low | Verdict always present and honest about coverage |
| P-03 | F-03 | `.claude/skills/spec-creator/SKILL.md` (workflow order section) or `.claude/agents/README.md` | Make `docs` (doc-writer, given the plan path) an explicit step after `test` and before review; list pr-self-review as the final gate | No more commits without a docs pass |
| P-04 | F-04 | `.claude/agents/implementation-planner.md` | Record the spec's content hash / mtime at the top of the plan; instruct main session to re-run the planner (or append a delta) when the spec changes after planning started | Plan stays in step with the spec |
| P-05 | F-05 | `.claude/agents/security-reviewer.md` and `architecture-reviewer.md` briefs | Accept an optional spec path in the brief and always pass it | Ledger attribution by path, not pointer |

## Insight candidates

- Root `INSIGHTS.md`: "A feature spanning ≥ 3 modules (~100 files) overruns implementation-planner (`maxTurns: 20`) and plan-verifier (`maxTurns: 25`); split the spec or raise the limits before planning."
- Root `INSIGHTS.md`: "Pass the spec/plan path in every reviewer brief, including security-reviewer — otherwise the workflow ledger attributes it by pointer."

## Data gaps

- Expired transcripts: `85081a72` (marked `expired` by the digest although the session is from today; its 6 subagent transcripts are missing — cause not verified).
- Pointer-attributed ledger lines: 1 (review, security-reviewer `a46f653e`) — likely belongs to this feature (same session as path-attributed reviewers).
- Subagent transcripts not found: `ac665006`, `a0a8b14d`, `a26729d3` (implement), `adfb95fc`, `a2555767`, `a9c65be5` (test).
- Excerpts: 2 (both "hit turn limit"), no `file`/`line` given, so no transcript lines were read; `excerpts_dropped: 0`.
- Review verdicts (PASS/BLOCK/CLEAN/ISSUES) are not in the digest; the ledger heads stop at `c64ec24`, so the commit `dd05494` itself is outside the ledger span.
