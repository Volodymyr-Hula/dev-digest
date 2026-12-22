/* helpers.ts — pure form logic of the eval case editor. */
import type { EvalCase, EvalCaseInput, EvalCaseResult, EvalExpectation } from "@devdigest/shared";

export type ExpectationType = EvalExpectation["type"];

/** Everything the user edits; numbers stay strings so half-typed input is kept as typed. */
export interface CaseForm {
  name: string;
  diff: string;
  prTitle: string;
  prBody: string;
  notes: string;
  type: ExpectationType;
  wholeDiff: boolean;
  file: string;
  startLine: string;
  endLine: string;
}

export const EMPTY_FORM: CaseForm = {
  name: "",
  diff: "",
  prTitle: "",
  prBody: "",
  notes: "",
  type: "must_find",
  wholeDiff: false,
  file: "",
  startLine: "",
  endLine: "",
};

/** Form fields that can carry an error message (keys of `caseEditor.errors`). */
export type FieldKey = "name" | "input_diff" | "expected_file" | "expected_start_line" | "expected_end_line";

export function formFromCase(c: EvalCase): CaseForm {
  const e = c.expected_output;
  const base = {
    name: c.name,
    diff: c.input_diff,
    prTitle: c.input_meta.title ?? "",
    prBody: c.input_meta.body ?? "",
    notes: c.notes ?? "",
  };
  if ("whole_diff" in e) {
    return { ...base, type: e.type, wholeDiff: true, file: "", startLine: "", endLine: "" };
  }
  return {
    ...base,
    type: e.type,
    wholeDiff: false,
    file: e.file,
    startLine: String(e.start_line),
    endLine: String(e.end_line),
  };
}

/** A line number typed by the user: a positive integer, else null. */
export function parseLine(v: string): number | null {
  const s = v.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

function usesWholeDiff(form: CaseForm): boolean {
  return form.type === "must_not_flag" && form.wholeDiff;
}

/** The expectation as it will be stored; null while the file or a line is missing or invalid. */
export function buildExpectation(form: CaseForm): EvalExpectation | null {
  if (usesWholeDiff(form)) return { type: "must_not_flag", whole_diff: true };
  const start = parseLine(form.startLine);
  const end = parseLine(form.endLine);
  if (!form.file || start === null || end === null) return null;
  const range = { file: form.file, start_line: start, end_line: end };
  return form.type === "must_find" ? { type: "must_find", ...range } : { type: "must_not_flag", ...range };
}

/** Read-only JSON of the form's expectation; fields that are not valid yet show as null. */
export function previewExpectation(form: CaseForm): Record<string, unknown> {
  if (usesWholeDiff(form)) return { type: "must_not_flag", whole_diff: true };
  return {
    type: form.type,
    file: form.file || null,
    start_line: parseLine(form.startLine),
    end_line: parseLine(form.endLine),
  };
}

/** The save payload, or null while the client-side guard fails. */
export function toInput(form: CaseForm): EvalCaseInput | null {
  const name = form.name.trim();
  const expected = buildExpectation(form);
  if (!name || !expected) return null;
  return {
    name,
    input_diff: form.diff,
    input_meta: { title: form.prTitle || null, body: form.prBody || null },
    expected_output: expected,
    notes: form.notes || null,
  };
}

/** Fields the client-side guard rejects; `touched` limits the empty-name error to after the user left it. */
export function invalidFields(form: CaseForm, nameTouched: boolean): Set<FieldKey> {
  const bad = new Set<FieldKey>();
  if (!form.name.trim() && nameTouched) bad.add("name");
  if (!usesWholeDiff(form)) {
    if (form.startLine !== "" && parseLine(form.startLine) === null) bad.add("expected_start_line");
    if (form.endLine !== "" && parseLine(form.endLine) === null) bad.add("expected_end_line");
  }
  return bad;
}

/** Compares the fields that count: the file and lines are ignored for a whole-diff expectation. */
function comparable(f: CaseForm): CaseForm {
  return usesWholeDiff(f) ? { ...f, file: "", startLine: "", endLine: "" } : { ...f, wholeDiff: false };
}

export function isDirty(form: CaseForm, baseline: CaseForm): boolean {
  const a = comparable(form);
  const b = comparable(baseline);
  return (Object.keys(a) as (keyof CaseForm)[]).some((k) => a[k] !== b[k]);
}

const SERVER_FIELDS: Record<string, FieldKey> = {
  name: "name",
  input_diff: "input_diff",
  "expected_output.file": "expected_file",
  "expected_output.start_line": "expected_start_line",
  "expected_output.end_line": "expected_end_line",
};

/** Form field of a rejected save's `details.field`; null for anything the form has no field for. */
export function fieldKeyOf(serverField: string | null): FieldKey | null {
  return serverField ? (SERVER_FIELDS[serverField] ?? null) : null;
}

/** The newer of two results of one case; on a tie `a` (the server's copy) wins. */
export function latestResult(a: EvalCaseResult | null, b: EvalCaseResult | null): EvalCaseResult | null {
  if (!a || !b) return a ?? b;
  return b.finished_at > a.finished_at ? b : a;
}

/** Milliseconds as seconds with one decimal ("1.8"). */
export function formatSeconds(ms: number): string {
  return (ms / 1000).toFixed(1);
}

/** True when a rejected save names the diff size limit (the server words it "larger than the limit"). */
export function isOverLimit(err: unknown): boolean {
  return err instanceof Error && /larger than the limit/i.test(err.message);
}
