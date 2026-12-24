import { describe, it, expect } from 'vitest';
import {
  Review,
  Finding,
  Intent,
  BlastRadius,
  Risks,
  PrHistory,
  PrBrief,
  PrBriefGenerated,
  PrBriefResponse,
  ReviewFocusItem,
  PriorPrsResponse,
  SmartDiff,
  Conformance,
  OnboardingTour,
  OnboardingResponse,
  EvalExpectation,
  EvalCaseInput,
  EvalRunInput,
  MemoryItem,
  RunTrace,
  Settings,
  Repo,
  PrDetail,
  IntentClassification,
  FEATURE_MODELS,
  RunRequest,
  MultiAgentRun,
} from '@devdigest/shared';
import { toJsonSchema } from '../src/platform/structured.js';
import * as t from '../src/db/schema.js';

/**
 * Contract tests — parse/round-trip the fixtures from data.jsx/data2.jsx
 * so feature agents can rely on the schemas matching the prototype data.
 */
describe('AI contracts parse fixtures', () => {
  it('Review + Finding (data.jsx VERDICT/FINDINGS)', () => {
    const review = Review.parse({
      verdict: 'request_changes',
      summary: 'Two blockers before merge.',
      score: 61,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key in commit',
          file: 'src/config.ts',
          start_line: 12,
          end_line: 12,
          rationale: 'Line 12 contains a literal `sk_live_` Stripe key.',
          suggestion: 'Move to env and rotate.',
          confidence: 0.98,
          kind: 'secret_leak',
        },
      ],
    });
    expect(review.findings).toHaveLength(1);
    expect(review.score).toBe(61);
  });

  it('lethal-trifecta Finding variant', () => {
    const f = Finding.parse({
      id: 'f2',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Lethal trifecta',
      file: 'src/api/public/webhooks.ts',
      start_line: 61,
      end_line: 74,
      rationale: 'all three legs present',
      confidence: 0.79,
      kind: 'lethal_trifecta',
      trifecta_components: ['private_data_access', 'untrusted_input', 'exfil_path'],
      evidence: [{ component: 'untrusted_input', file: 'src/api/public/webhooks.ts', line: 61 }],
    });
    expect(f.trifecta_components).toContain('exfil_path');
  });

  it('Intent / BlastRadius / Risks / PrHistory', () => {
    expect(() =>
      Intent.parse({ intent: 'x', in_scope: ['a'], out_of_scope: ['b'] }),
    ).not.toThrow();
    expect(() =>
      BlastRadius.parse({
        changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
        downstream: [
          {
            symbol: 'rateLimit',
            callers: [{ name: 'publicRouter', file: 'b.ts', line: 23 }],
            endpoints_affected: ['GET /x'],
            crons_affected: ['c'],
          },
        ],
        summary: 's',
      }),
    ).not.toThrow();
    expect(() =>
      Risks.parse({
        risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      PrHistory.parse({
        history: [
          {
            pr_number: 401,
            title: 't',
            merged_at: '2026-03-18',
            author: 'a',
            files_overlap: [],
            notes: 'n',
          },
        ],
      }),
    ).not.toThrow();
  });

  it('SmartDiff (data.jsx DIFF)', () => {
    const d = SmartDiff.parse({
      groups: [
        {
          role: 'core',
          files: [{ path: 'a.ts', additions: 84, deletions: 0, finding_lines: [28, 52] }],
        },
      ],
      split_suggestion: { too_big: false, total_lines: 285, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('core');
  });

  it('OnboardingTour / OnboardingResponse (SPEC-02 C-01, C-03)', () => {
    const tour = {
      architecture: { summary: 'A small API.', diagram: 'flowchart LR\n  A --> B' },
      critical_paths: [{ path: 'src/a.ts', reason: 'entry point' }],
      run_steps: [{ command: 'pnpm dev', source_path: 'package.json' }],
      reading_path: [{ path: 'src/b.ts', reason: 'next' }],
      first_tasks: [{ title: 'Fix a TODO', why: 'small', paths: ['src/a.ts'] }],
      meta: {
        indexed_sha: 'deadbeef',
        files_indexed: 12,
        index_status: 'full',
        model: 'm',
        generated_at: '2026-12-06T12:00:00.000Z',
        setup_sources: ['package.json'],
      },
    };
    expect(OnboardingTour.parse(tour).critical_paths[0]!.path).toBe('src/a.ts');
    // placeholder sha and no diagram are valid
    expect(() =>
      OnboardingTour.parse({
        ...tour,
        architecture: { summary: '', diagram: null },
        meta: { ...tour.meta, indexed_sha: null },
      }),
    ).not.toThrow();

    const response = {
      tour,
      generation: {
        status: 'failed',
        error_code: 'llm_failed',
        error: 'Model call failed: x',
        started_at: '2026-12-06T12:00:00.000Z',
        finished_at: null,
      },
      index: { last_indexed_sha: null, files_indexed: 0, status: 'degraded' },
    };
    expect(OnboardingResponse.parse(response).generation!.error_code).toBe('llm_failed');
    expect(() => OnboardingResponse.parse({ tour: null, generation: null, index: response.index })).not.toThrow();

    // the removed pre-SPEC-02 shape is not a tour
    expect(OnboardingTour.safeParse({ sections: [{ kind: 'architecture', title: 'T', body: 'b', links: [] }] }).success).toBe(false);
  });

  it('OnboardingTour rejects over-limit content (C-03 limits)', () => {
    const base = {
      architecture: { summary: 's', diagram: null },
      critical_paths: [],
      run_steps: [],
      reading_path: [],
      first_tasks: [],
      meta: {
        indexed_sha: null,
        files_indexed: 0,
        index_status: 'full',
        model: 'm',
        generated_at: 'x',
        setup_sources: [],
      },
    };
    const item = (i: number) => ({ path: `f${i}.ts`, reason: 'r' });
    const task = (paths: string[]) => ({ title: 't', why: 'w', paths });
    const bad = (over: object) => OnboardingTour.safeParse({ ...base, ...over }).success;

    expect(bad({})).toBe(true);
    expect(bad({ architecture: { summary: 's'.repeat(1500), diagram: null } })).toBe(true);
    expect(bad({ architecture: { summary: 's'.repeat(1501), diagram: null } })).toBe(false);
    expect(bad({ critical_paths: [{ path: 'a.ts', reason: 'r'.repeat(161) }] })).toBe(false);
    expect(bad({ critical_paths: Array.from({ length: 8 }, (_, i) => item(i)) })).toBe(true);
    expect(bad({ critical_paths: Array.from({ length: 9 }, (_, i) => item(i)) })).toBe(false);
    expect(bad({ reading_path: Array.from({ length: 11 }, (_, i) => item(i)) })).toBe(false);
    expect(bad({ run_steps: Array.from({ length: 13 }, () => ({ command: 'c', source_path: 'p' })) })).toBe(false);
    expect(bad({ first_tasks: Array.from({ length: 6 }, () => task(['a.ts'])) })).toBe(false);
    expect(bad({ first_tasks: [task([])] })).toBe(false);
    expect(bad({ first_tasks: [task(['a', 'b', 'c', 'd'])] })).toBe(false);
    expect(bad({ first_tasks: [{ title: 't'.repeat(81), why: 'w', paths: ['a'] }] })).toBe(false);
    expect(bad({ meta: { ...base.meta, index_status: 'weird' } })).toBe(false);
  });

  it('EvalExpectation accepts a range or a whole-diff must_not_flag, nothing in between', () => {
    const ok = (v: unknown) => EvalExpectation.safeParse(v).success;
    const range = { file: 'a.ts', start_line: 1, end_line: 3 };
    // Expected: both types accept a file with a line range.
    expect(ok({ type: 'must_find', ...range })).toBe(true);
    expect(ok({ type: 'must_not_flag', ...range })).toBe(true);
    // Expected: only must_not_flag may cover the whole diff.
    expect(ok({ type: 'must_not_flag', whole_diff: true })).toBe(true);
    expect(ok({ type: 'must_find', whole_diff: true })).toBe(false);
    // Expected: a whole-diff expectation with a range is ambiguous and rejected.
    expect(ok({ type: 'must_not_flag', whole_diff: true, ...range })).toBe(false);
    // Expected: a range without its lines is rejected.
    expect(ok({ type: 'must_find', file: 'a.ts' })).toBe(false);
  });

  it('EvalCaseInput rejects a blank name; EvalRunInput allows 1 to 5 trials', () => {
    const input = {
      name: 'case',
      input_diff: '',
      input_meta: { title: null, body: null },
      expected_output: { type: 'must_not_flag', whole_diff: true },
      notes: null,
    };
    // Expected: a name made of spaces is empty after trimming.
    expect(EvalCaseInput.safeParse(input).success).toBe(true);
    expect(EvalCaseInput.safeParse({ ...input, name: '  ' }).success).toBe(false);
    // Expected: 0 and 6 are outside the allowed number of trials.
    expect([0, 1, 5, 6].map((trials) => EvalRunInput.safeParse({ trials }).success)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('Conformance / MemoryItem', () => {
    expect(() =>
      Conformance.parse({
        spec_id: 's1',
        spec_title: 'Spec',
        items: [{ requirement: 'r', status: 'implemented' }],
        completeness_pct: 80,
      }),
    ).not.toThrow();
    expect(() =>
      MemoryItem.parse({
        content: 'c',
        scope: 'team',
        kind: 'decision',
        confidence: 0.92,
        sources: [{ pr: 401, context: 'ctx' }],
      }),
    ).not.toThrow();
  });

  it('RunTrace (data2.jsx TRACE single-document)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, cost_usd: 0.06, findings: 3, grounding: '3/3 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [{ tool: 'read_file', args: "'src/config.ts'", meta: '1,240 bytes', ms: 120 }],
      raw_output: '{}',
      memory_pulled: [{ pr: 288, text: 'verified via stripe-signature' }],
      specs_read: ['specs/security-baseline.md'],
      log: [{ t: '00.00', kind: 'info', msg: 'started' }],
    });
    expect(trace.tool_calls).toHaveLength(1);
    // Traces persisted before skills existed have no skills_used → defaults to [].
    expect(trace.skills_used).toEqual([]);
  });
});

describe('RunTrace project_context (SPEC-01, C-06, AC-086)', () => {
  const base = {
    config: { agent: 'A', model: 'm', source: 'local' },
    stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, cost_usd: 0, findings: 0, grounding: '0/0 passed' },
    prompt_assembly: { system: 's', user: 'u' },
    tool_calls: [],
    raw_output: '{}',
    memory_pulled: [],
    specs_read: [],
    log: [],
  };

  it('parses a trace stored before project context existed, leaving the fields absent', () => {
    const trace = RunTrace.parse(base);
    expect(trace.project_context).toBeUndefined();
    expect(trace.project_context_tokens).toBeUndefined();
  });

  it('parses entries carrying every status, both source kinds and an optional reason', () => {
    const statuses = ['included', 'truncated', 'missing', 'unreadable', 'skipped_budget'] as const;
    const trace = RunTrace.parse({
      ...base,
      project_context: statuses.map((status, i) => ({
        path: `docs/${status}.md`,
        sources: i % 2 === 0 ? [{ kind: 'agent' }] : [{ kind: 'agent' }, { kind: 'skill', id: 's1', name: 'sec' }],
        tokens: status === 'included' || status === 'truncated' ? 100 : 0,
        status,
        ...(status === 'unreadable' ? { reason: 'not_utf8' } : {}),
      })),
      project_context_tokens: 200,
    });
    expect(trace.project_context!.map((e) => e.status)).toEqual([...statuses]);
    expect(trace.project_context![3]!.reason).toBe('not_utf8');
    expect(trace.project_context![1]!.sources[1]).toEqual({ kind: 'skill', id: 's1', name: 'sec' });
    expect(trace.project_context_tokens).toBe(200);
  });

  it('rejects an unknown status and a negative token count', () => {
    const entry = { path: 'docs/a.md', sources: [{ kind: 'agent' }], tokens: 1, status: 'included' };
    expect(RunTrace.safeParse({ ...base, project_context: [{ ...entry, status: 'weird' }] }).success).toBe(false);
    expect(RunTrace.safeParse({ ...base, project_context: [{ ...entry, tokens: -1 }] }).success).toBe(false);
    expect(RunTrace.safeParse({ ...base, project_context: [{ ...entry, sources: [{ kind: 'skill' }] }] }).success).toBe(false);
  });
});

/** A stored PR brief as the API serves it (SPEC-03 C-02). */
const validBrief = (over: Record<string, unknown> = {}) => ({
  summary: 'Adds a limiter.',
  risks: { risks: [{ kind: 'security', title: 'T', explanation: 'E', severity: 'high', file_refs: ['a.ts:1-3'] }] },
  review_focus: [{ file: 'a.ts', line: 1, reason: 'start here' }],
  intent: { intent: 'x', in_scope: ['a'], out_of_scope: ['b'] },
  blast: null,
  history: null,
  head_sha: 'a1b2c3d4',
  generated_at: '2026-12-06T09:00:00.000Z',
  model: 'gpt-4.1',
  provider: 'openai',
  tokens_in: 2400,
  tokens_out: 410,
  cost_usd: 0.014,
  missing_inputs: ['blast'],
  dropped_refs: 0,
  ...over,
});

describe('BlastRadius additive fields + PriorPrsResponse (blast-radius FR-001, FR-003)', () => {
  // Shape persisted before the additive fields existed: must keep parsing so stored PrBriefs stay valid.
  const legacyBlast = {
    changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'rateLimit',
        callers: [{ name: 'publicRouter', file: 'b.ts', line: 23 }],
        endpoints_affected: ['GET /x'],
        crons_affected: ['c'],
      },
    ],
    summary: 's',
  };

  const extendedBlast = {
    ...legacyBlast,
    downstream: [
      {
        symbol: 'rateLimit',
        file: 'a.ts',
        kind: 'function',
        rank: 0.42,
        callers_truncated: true,
        callers: [{ name: 'rateLimit', file: 'b.ts', line: 23, rank: 0.31 }],
        endpoints_affected: ['GET /x'],
        crons_affected: ['job:nightly'],
      },
    ],
    summary: '1 symbol · 1 caller · 1 endpoint · 1 cron',
    counts: { symbols: 1, callers: 1, endpoints: 1, crons: 1 },
    limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
    degraded: true,
    reason: 'index_partial',
  };

  const history = [
    { pr_number: 401, title: 't', merged_at: '2026-03-18', author: 'a', files_overlap: ['a.ts'], notes: '' },
  ];

  it('still parses a legacy BlastRadius and adds no new keys to it', () => {
    const parsed = BlastRadius.parse(legacyBlast);
    expect(parsed).toEqual(legacyBlast);
    expect(parsed.counts).toBeUndefined();
    expect(parsed.degraded).toBeUndefined();
    expect(parsed.reason).toBeUndefined();
  });

  it('parses an extended BlastRadius and keeps every additive field', () => {
    const parsed = BlastRadius.parse(extendedBlast);
    expect(parsed.counts).toEqual({ symbols: 1, callers: 1, endpoints: 1, crons: 1 });
    expect(parsed.limits).toEqual({ max_callers_per_symbol: 20, bfs_depth: 2 });
    expect(parsed.degraded).toBe(true);
    expect(parsed.reason).toBe('index_partial');
    const d = parsed.downstream[0]!;
    expect(d).toMatchObject({ file: 'a.ts', kind: 'function', rank: 0.42, callers_truncated: true });
    expect(d.callers[0]!.rank).toBe(0.31);
  });

  it('accepts every documented degraded reason and rejects an unknown one', () => {
    for (const reason of ['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']) {
      expect(BlastRadius.safeParse({ ...legacyBlast, degraded: true, reason }).success).toBe(true);
    }
    expect(BlastRadius.safeParse({ ...legacyBlast, degraded: true, reason: 'no_github_token' }).success).toBe(false);
    expect(BlastRadius.safeParse({ ...extendedBlast, reason: 'because' }).success).toBe(false);
  });

  it('rejects malformed additive fields (non-integer counts, non-boolean degraded)', () => {
    expect(
      BlastRadius.safeParse({ ...extendedBlast, counts: { symbols: 1.5, callers: 1, endpoints: 1, crons: 1 } }).success,
    ).toBe(false);
    expect(BlastRadius.safeParse({ ...extendedBlast, limits: { max_callers_per_symbol: 20 } }).success).toBe(false);
    expect(BlastRadius.safeParse({ ...extendedBlast, degraded: 'yes' }).success).toBe(false);
  });

  it('PrBrief with a legacy blast still parses; so does one with an extended blast', () => {
    const brief = validBrief({ history: { history } });
    expect(PrBrief.safeParse({ ...brief, blast: legacyBlast }).success).toBe(true);
    const extended = PrBrief.parse({ ...brief, blast: extendedBlast });
    expect(extended.blast?.reason).toBe('index_partial');
  });

  it('PriorPrsResponse parses with and without degraded/reason', () => {
    const plain = PriorPrsResponse.parse({ history });
    expect(plain.history).toHaveLength(1);
    expect(plain.degraded).toBeUndefined();
    expect(plain.reason).toBeUndefined();

    const degraded = PriorPrsResponse.parse({ history: [], degraded: true, reason: 'rate_limited' });
    expect(degraded).toMatchObject({ history: [], degraded: true, reason: 'rate_limited' });

    for (const reason of ['no_github_token', 'github_failed', 'rate_limited']) {
      expect(PriorPrsResponse.safeParse({ history: [], degraded: true, reason }).success).toBe(true);
    }
  });

  it('PriorPrsResponse rejects an unknown reason (including blast-only reasons) and a missing history', () => {
    expect(PriorPrsResponse.safeParse({ history: [], degraded: true, reason: 'timeout' }).success).toBe(false);
    expect(PriorPrsResponse.safeParse({ history: [], degraded: true, reason: 'index_partial' }).success).toBe(false);
    expect(PriorPrsResponse.safeParse({ degraded: true, reason: 'github_failed' }).success).toBe(false);
  });

  it('PrHistory is unchanged: it neither requires nor keeps degraded/reason', () => {
    expect(PrHistory.safeParse({ history }).success).toBe(true);
    expect(PrHistory.parse({ history, degraded: true, reason: 'github_failed' })).toEqual({ history });
  });
});

describe('platform DTOs', () => {
  it('Settings defaults + passthrough', () => {
    const s = Settings.parse({ extra_key: 'x' });
    expect(s.theme).toBe('dark');
    expect((s as Record<string, unknown>).extra_key).toBe('x');
  });

  it('Repo + PrDetail', () => {
    expect(() =>
      Repo.parse({
        id: 'r1',
        workspace_id: 'w1',
        owner: 'acme',
        name: 'payments-api',
        full_name: 'acme/payments-api',
        default_branch: 'main',
        clone_path: null,
        last_polled_at: null,
        created_by: null,
      }),
    ).not.toThrow();
    expect(() =>
      PrDetail.parse({
        number: 482,
        title: 't',
        author: 'a',
        branch: 'b',
        base: 'main',
        head_sha: 'sha',
        additions: 1,
        deletions: 0,
        files_count: 1,
        status: 'open',
        files: [],
        commits: [],
      }),
    ).not.toThrow();
  });
});

describe('IntentClassification (classifier output contract)', () => {
  it('serialises to a strict JSON schema with no length/size constraints and no confidence key', () => {
    const { schema } = toJsonSchema(IntentClassification, 'IntentClassification');
    const text = JSON.stringify(schema);
    // strict json_schema providers reject these; caps are applied in code instead
    for (const keyword of ['minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum']) {
      expect(text).not.toContain(`"${keyword}"`);
    }
    // confidence is computed deterministically, never taken from the model
    expect(Object.keys((schema as { properties: object }).properties)).not.toContain('confidence');
    expect(Object.keys((schema as { properties: object }).properties).sort()).toEqual(
      ['in_scope', 'intent_class', 'out_of_scope', 'rationale', 'summary'],
    );
  });

  it('rejects an unknown intent_class and strips a model-supplied confidence', () => {
    const ok = { intent_class: 'feature', summary: 's', rationale: 'r', in_scope: [], out_of_scope: [] };
    expect(IntentClassification.safeParse({ ...ok, intent_class: 'rewrite' }).success).toBe(false);
    expect(IntentClassification.parse({ ...ok, confidence: 'high' })).not.toHaveProperty('confidence');
  });
});

describe('feature-model registry: review_intent', () => {
  it('defaults to OpenRouter deepseek-v4-flash with the "PR Intent (classifier)" label', () => {
    expect(FEATURE_MODELS.find((f) => f.id === 'review_intent')).toMatchObject({
      label: 'PR Intent (classifier)',
      defaultProvider: 'openrouter',
      defaultModel: 'deepseek/deepseek-v4-flash',
    });
  });
});

describe('PR Brief contracts (SPEC-03 C-01..C-06)', () => {
  const generated = {
    summary: 'Adds a limiter.',
    risks: [{ kind: 'security', title: 'T', explanation: 'E', severity: 'medium', file_refs: ['a.ts', 'a.ts:12', 'a.ts:12-18'] }],
    review_focus: [{ file: 'a.ts', line: 12, reason: 'start here' }],
  };

  it('C-01: PrBriefGenerated accepts the model output shape (refs as path | path:line | path:start-end)', () => {
    expect(PrBriefGenerated.parse(generated)).toEqual(generated);
    expect(PrBriefGenerated.safeParse({ summary: 's', risks: [], review_focus: [] }).success).toBe(true);
  });

  it('C-01: PrBriefGenerated rejects a missing summary, an unknown severity and a non-integer line', () => {
    const { summary: _summary, ...noSummary } = generated;
    expect(PrBriefGenerated.safeParse(noSummary).success).toBe(false);
    expect(
      PrBriefGenerated.safeParse({ ...generated, risks: [{ ...generated.risks[0], severity: 'critical' }] }).success,
    ).toBe(false);
    expect(
      PrBriefGenerated.safeParse({ ...generated, review_focus: [{ file: 'a.ts', line: 1.5, reason: 'r' }] }).success,
    ).toBe(false);
    expect(PrBriefGenerated.safeParse({ ...generated, review_focus: [{ file: 'a.ts', reason: 'r' }] }).success).toBe(false);
  });

  it('C-01: the model-facing schema is strict-json-schema safe (no length/size keywords) and has exactly summary, risks, review_focus', () => {
    const { schema } = toJsonSchema(PrBriefGenerated, 'PrBriefGenerated');
    const text = JSON.stringify(schema);
    for (const keyword of ['minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum']) {
      expect(text).not.toContain(`"${keyword}"`);
    }
    expect(Object.keys((schema as { properties: object }).properties).sort()).toEqual(['review_focus', 'risks', 'summary']);
  });

  it('C-02: PrBrief parses the stored shape, with nullable intent, blast and history', () => {
    const full = PrBrief.parse(validBrief());
    expect(full.head_sha).toBe('a1b2c3d4');
    expect(full.review_focus[0]).toEqual({ file: 'a.ts', line: 1, reason: 'start here' });

    expect(PrBrief.safeParse(validBrief({ intent: null, blast: null, history: null, cost_usd: null })).success).toBe(true);
    expect(PrBrief.safeParse(validBrief({ missing_inputs: ['intent', 'blast', 'description', 'specs'] })).success).toBe(true);
    expect(PrBrief.safeParse(validBrief({ history: { history: [{ pr_number: 401, title: 't', merged_at: '2026-03-18', author: 'a', files_overlap: [], notes: '' }] } })).success).toBe(true);
  });

  it('C-02: PrBrief rejects a focus line below 1, a negative dropped_refs, non-integer tokens, an unknown missing input and a missing head_sha', () => {
    expect(PrBrief.safeParse(validBrief({ review_focus: [{ file: 'a.ts', line: 0, reason: 'r' }] })).success).toBe(false);
    expect(ReviewFocusItem.safeParse({ file: 'a.ts', line: 0, reason: 'r' }).success).toBe(false);
    expect(ReviewFocusItem.safeParse({ file: 'a.ts', line: 1, reason: 'r' }).success).toBe(true);
    expect(PrBrief.safeParse(validBrief({ dropped_refs: -1 })).success).toBe(false);
    expect(PrBrief.safeParse(validBrief({ tokens_in: 1.5 })).success).toBe(false);
    expect(PrBrief.safeParse(validBrief({ missing_inputs: ['history'] })).success).toBe(false);
    const { head_sha: _h, ...noHead } = validBrief();
    expect(PrBrief.safeParse(noHead).success).toBe(false);
  });

  it('C-02: the pre-brief shape (intent, blast, risks, history only) no longer parses, so an old stored row reads as "no brief"', () => {
    const legacy = {
      intent: { intent: 'x', in_scope: [], out_of_scope: [] },
      blast: { changed_symbols: [], downstream: [], summary: 's' },
      risks: { risks: [] },
      history: { history: [] },
    };
    expect(PrBrief.safeParse(legacy).success).toBe(false);
  });

  it('C-03/C-04: PrBriefResponse is { brief, stale } and allows brief null', () => {
    expect(PrBriefResponse.parse({ brief: null, stale: false })).toEqual({ brief: null, stale: false });
    const withBrief = PrBriefResponse.parse({ brief: validBrief(), stale: true });
    expect(withBrief.stale).toBe(true);
    expect(withBrief.brief?.model).toBe('gpt-4.1');
    expect(PrBriefResponse.safeParse({ brief: null }).success).toBe(false);
    expect(PrBriefResponse.safeParse({ stale: false }).success).toBe(false);
  });

  it('C-06: agent_runs accepts kind "brief" and has a nullable integer attempts column', () => {
    expect(t.agentRuns.kind.enumValues).toEqual(expect.arrayContaining(['review', 'intent', 'brief']));
    expect(t.agentRuns.attempts.notNull).toBe(false);
    expect(t.agentRuns.attempts.dataType).toBe('number');
  });

  it('the risk_brief feature model exists with the documented default (openai gpt-4.1)', () => {
    expect(FEATURE_MODELS.find((f) => f.id === 'risk_brief')).toMatchObject({
      defaultProvider: 'openai',
      defaultModel: 'gpt-4.1',
    });
  });
});

describe('RunRequest.agentIds limits (multi-agent-review AC-029, MC-01)', () => {
  const ids = (count: number) =>
    Array.from({ length: count }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  const ok = (body: unknown) => RunRequest.safeParse(body).success;

  it('accepts 1 to 20 agent ids and rejects an empty or a longer set', () => {
    // Expected: the smallest and the largest allowed set both pass, ids kept as sent.
    expect(RunRequest.parse({ agentIds: ids(1) }).agentIds).toEqual(ids(1));
    expect(RunRequest.parse({ agentIds: ids(20) }).agentIds).toEqual(ids(20));
    // Expected: an empty set and 21 ids are validation errors.
    expect(ok({ agentIds: [] })).toBe(false);
    expect(ok({ agentIds: ids(21) })).toBe(false);
    // Expected: an id that is not a UUID cannot name an agent and is rejected.
    expect(ok({ agentIds: ['not-a-uuid'] })).toBe(false);
  });

  it('keeps the single-agent and all-enabled forms valid without agentIds (AC-030)', () => {
    // Expected: the new field is optional.
    expect(ok({ agentId: 'a1' })).toBe(true);
    expect(ok({ all: true })).toBe(true);
  });
});

describe('MultiAgentRun (multi-agent-review MC-03, MC-04)', () => {
  const column = {
    run_id: 'r1',
    agent_id: null,
    agent_name: 'Deleted Agent',
    provider: null,
    model: null,
    status: 'cancelled',
    error: null,
    verdict: null,
    score: null,
    summary: null,
    duration_ms: null,
    cost_usd: null,
    findings: [],
  };
  const take = (verdict: string) => ({
    run_id: 'r1',
    agent_id: null,
    persona: 'Deleted Agent',
    verdict,
    finding_ids: [],
  });
  const run = (over: { column?: object; takes?: object[] } = {}) => ({
    id: 'm1',
    pr_id: 'p1',
    pr_number: 482,
    pr_title: 'Add a limiter',
    head_sha: 'a1b2c3d4',
    ran_at: '2026-12-01T09:00:00.000Z',
    agent_count: 1,
    total_duration_ms: null,
    total_cost_usd: null,
    columns: [{ ...column, ...over.column }],
    conflicts: [
      {
        file: 'a.ts',
        start_line: 1,
        end_line: 5,
        title: 'T',
        is_conflict: true,
        takes: over.takes ?? [take('CRITICAL')],
      },
    ],
  });
  const ok = (v: unknown) => MultiAgentRun.safeParse(v).success;

  it('accepts a run whose agent was deleted, with unknown duration and cost', () => {
    const parsed = MultiAgentRun.parse(run());

    // Expected: the column outlives its agent, named from the stored run (EC-05).
    expect(parsed.columns[0]).toMatchObject({ agent_id: null, agent_name: 'Deleted Agent' });
    // Expected: unknown totals are null, not zero (AC-046, EC-09).
    expect(parsed).toMatchObject({ total_duration_ms: null, total_cost_usd: null });
  });

  it('accepts every column status of AC-040 and rejects any other', () => {
    // Expected: the five statuses, including queued and cancelled.
    for (const status of ['queued', 'running', 'done', 'failed', 'cancelled']) {
      expect(ok(run({ column: { status } }))).toBe(true);
    }
    // Expected: a status outside the list is not part of the contract.
    expect(ok(run({ column: { status: 'pending' } }))).toBe(false);
  });

  it('accepts the verdicts "ignored" and "no_result" beside the severities', () => {
    // Expected: a severity, "did not flag" and "no result" are the whole verdict set (AC-065, AC-066).
    for (const verdict of ['CRITICAL', 'WARNING', 'SUGGESTION', 'ignored', 'no_result']) {
      expect(ok(run({ takes: [take(verdict)] }))).toBe(true);
    }
    // Expected: any other verdict is rejected.
    expect(ok(run({ takes: [take('flagged')] }))).toBe(false);
  });
});
