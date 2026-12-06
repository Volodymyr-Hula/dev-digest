# Spec template

Copy everything inside the fence. IDs are zero-padded, never reused, and stay stable across edits (a removed item keeps its ID with `~~strikethrough~~` and a reason).

```markdown
<!-- spec-creator -->
# Spec: <feature name>
Spec ID: SPEC-NN
Status: draft | approved | implemented
Supersedes: <path of the spec / spec section whose decision this replaces, or "None">
Modules: <server, client, reviewer-core, e2e, mcp — the ones touched>

## Problem and user
Who has the problem, what they do today, what it costs them. Two to five sentences. No solution here.

## Goals / Non-goals
### Goals
- **G-01** An outcome, measurable where possible.
### Non-goals
- What this spec deliberately does not cover, and why.

## User stories
- **US-01** As a <role>, I want <capability>, so that <benefit>. (Goals: G-01)

## Acceptance criteria (EARS)
Grouped by user story. Format per references/ears.md.
### US-01
- **AC-001** [event] When <trigger>, the <system> shall <observable response>. (Sources: IN-01, D-02)

## Edge cases
- **EC-01** <state or input> → expected behaviour: AC-00N | open question Q-0N.

## Non-functional requirements
- **NFR-01** [performance | accessibility | i18n | security | reliability | observability | limits] <measurable requirement>. (Sources: …)

## Module contracts
Every place where data crosses a module boundary for this feature.
| ID | Producer → consumer | Channel (route, shared contract, MCP tool, DB table) | Data (fields, shape) | New / changed / existing | ACs |
|----|----------------------|--------------------------------------------------------|----------------------|--------------------------|-----|
A changed `server/src/vendor/shared` contract names the client mirror (`client/src/vendor/shared`) and the effect on `reviewer-core` and `mcp/`.

## Inputs and provenance
| ID | Kind (user request, user answer, design PNG, artifact, code, existing spec, researcher report) | Reference (path, `path:line`, link, Q&A round) | What it contributed |
|----|------|-----------|---------------------|

Design findings from the analysis:
| ID | Kind (gap, corner case, contract, UX) | Design (IN-NN, screen) | Finding | Resolved in |
|----|------|--------|---------|-------------|

## Untrusted inputs
Data this feature consumes that the operator does not control (GitHub PR titles/bodies/diffs/comments, cloned repo content, LLM output, imported skill files, user-pasted text, …).
| Input | Enters at | Sink (LLM prompt, rendered DOM, SQL, file path, shell, log) | Required handling | ACs |
|-------|-----------|--------------------------------------------------------------|-------------------|-----|

## UX proposals
- **UX-01** [proposed | accepted | rejected | later] <improvement> — why, cost. Accepted → AC-00N.

## Open questions
- **Q-01** <question> — what depends on the answer (ACs / contracts), who decides.
```
