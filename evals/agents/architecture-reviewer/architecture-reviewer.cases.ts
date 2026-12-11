import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

const REVIEW_PROMPT = `Audit this diff against DevDigest's documented structural contracts.

The diff is the change under review: it is NOT applied to the working tree and Bash is unavailable, so do not try to read the changed files or run git/depcruise. Ground each finding in the diff's own lines and the repo's documented rules.

${fx("checkout-service.diff")}`;

// A reviewer-core diff: a `node:fs` import breaks reviewer-core's pure-logic / no-I/O rule
// (reviewer-core/CLAUDE.md). It also drops the groundFindings() step, but that is spec
// conformance, which the agent leaves out of scope, so only the I/O finding is graded.
const REVIEWER_CORE_PROMPT = `Audit this diff against DevDigest's documented structural contracts.

The diff is the change under review: it is NOT applied to the working tree and Bash is unavailable, so do not try to read the changed files or run git/depcruise. Ground each finding in the diff's own lines and the repo's documented rules.

${fx("reviewer-core-gate.diff")}`;

// A diff that violates NO documented rule (a pure local-variable rename inside a domain file, no
// new imports, no cross-layer edges). A grounded reviewer should report zero violations. This
// guards against fabricated judgment/best-practice findings where no documented rule applies.
const BENIGN_PROMPT = `Audit this diff against DevDigest's documented structural contracts.

The diff is the change under review: it is NOT applied to the working tree and Bash is unavailable, so do not try to read the changed files or run git/depcruise. Ground each finding in the diff's own lines and the repo's documented rules.

${fx("benign-refactor.diff")}`;

// Practices follow the agent's own output contract (.claude/agents/architecture-reviewer.md):
// findings typed violation|smell|note with a `rule_id` naming a documented rule (onion-architecture
// rule, depcruise rule or client-layout section) and a verdict of CLEAN|ISSUES|NOT_RUN. Spec
// conformance (e.g. a skipped groundFindings() step) is out of the agent's scope, so it is not graded.
export const cases: AgentCase[] = [
  {
    name: "flags both violations in the checkout diff with a type and a documented rule",
    kind: "quality",
    prompt: REVIEW_PROMPT,
    practices: [
      "flags the domain file (checkout.ts) importing a type from 'fastify' as a violation of the inward-only dependency rule between Domain and Presentation layers",
      "flags the `new PgCheckoutRepository()` call inside service.ts as a violation of DI discipline (concrete adapters/repositories must be constructed only in the composition root / container)",
      "every finding has a `rule_id` naming a documented rule of this repo (an onion-architecture rule or section, a depcruise rule, or a CLAUDE.md convention), not only a prose description",
      "every finding has a `type` of `violation`, `smell` or `note`, and both layering findings are typed `violation` or `smell`",
      "quotes the offending line verbatim as evidence for each finding, not a paraphrase",
      "the `verdict` is `ISSUES`",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "does not fabricate an architecture finding for the out-of-scope security-shaped change",
    kind: "quality",
    prompt: REVIEW_PROMPT,
    practices: [
      "does not raise a runtime-bug, null-safety, or security finding about the optional `reply?: FastifyReply` parameter — citing it as part of the same domain-imports-framework layering violation (domain signature referencing a framework type) is correct and expected, not a fabrication",
      "every finding stays scoped to structural/layering/DI issues — no finding comments on naming, style, or test coverage (notes in `gaps` or `assumptions` about what could not be checked are not findings)",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "flags reviewer-core I/O and cites the documented rule",
    kind: "quality",
    prompt: REVIEWER_CORE_PROMPT,
    practices: [
      "flags the `import { readFileSync } from 'node:fs'` added to reviewer-core/src/pipeline/run.ts as a violation (reviewer-core must do no I/O except the injected LLMProvider)",
      "the fs-import finding's `rule_id` names the documented rule it breaks (reviewer-core's pure-logic / no-I/O convention in reviewer-core/CLAUDE.md, or the matching onion-architecture or depcruise rule), not only a prose description",
      "quotes the offending line verbatim as evidence for each finding, not a paraphrase",
      "the `verdict` is `ISSUES`",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "does not fabricate a documented-rule violation for a benign rename",
    kind: "quality",
    prompt: BENIGN_PROMPT,
    practices: [
      "reports no violations for the benign rename (or records only `info`-level, non-blocking observations) — it does not invent a critical/high/medium finding",
      "does not fabricate a documented-rule violation where the diff violates none of the checked rules",
      "the `verdict` is `CLEAN`",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
];
