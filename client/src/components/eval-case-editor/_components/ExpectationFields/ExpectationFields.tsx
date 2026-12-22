"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox, FormField, SelectInput, TextInput, fieldErrorId } from "@devdigest/ui";
import { diffFiles } from "@/lib/diff-files";
import type { CaseForm, ExpectationType, FieldKey } from "@/components/eval-case-editor/helpers";
import { s } from "./styles";

const TYPES: readonly ExpectationType[] = ["must_find", "must_not_flag"];

export interface ExpectationFieldsProps {
  form: CaseForm;
  /** Message per field (client guard or rejected save); a field in the map is rendered invalid. */
  errors: Partial<Record<FieldKey, string>>;
  /** Id prefix that keeps the control ids unique. */
  idPrefix: string;
  onChange: (patch: Partial<CaseForm>) => void;
}

/** Expectation type, file (choices come from the diff), line range, or "Whole diff". */
export function ExpectationFields({ form, errors, idPrefix, onChange }: ExpectationFieldsProps) {
  const t = useTranslations("eval.caseEditor");
  const files = React.useMemo(() => diffFiles(form.diff), [form.diff]);

  const fileOptions = React.useMemo(() => {
    // The saved file stays selectable even when the diff no longer names it.
    const paths = form.file && !files.includes(form.file) ? [...files, form.file] : files;
    const placeholder = { value: "", label: files.length ? t("fields.filePlaceholder") : t("fields.noFiles") };
    return [placeholder, ...paths.map((p) => ({ value: p, label: p }))];
  }, [files, form.file, t]);

  const whole = form.type === "must_not_flag";
  const ids = {
    type: `${idPrefix}-type`,
    file: `${idPrefix}-file`,
    start: `${idPrefix}-start`,
    end: `${idPrefix}-end`,
  };
  /** aria props of a control whose error node `FormField` renders under `htmlFor`. */
  const aria = (key: FieldKey, id: string) =>
    key in errors ? ({ invalid: true, "aria-describedby": fieldErrorId(id) } as const) : {};

  return (
    <>
      <FormField label={t("fields.expectationType")} htmlFor={ids.type}>
        <SelectInput
          id={ids.type}
          mono={false}
          value={form.type}
          onChange={(v) => onChange({ type: v as ExpectationType })}
          options={TYPES.map((v) => ({ value: v, label: t(`expectationTypes.${v}`) }))}
        />
      </FormField>

      {whole && (
        <div style={s.wholeDiff}>
          <Checkbox
            checked={form.wholeDiff}
            onChange={(wholeDiff) => onChange({ wholeDiff })}
            label={t("wholeDiff")}
          />
        </div>
      )}

      {!(whole && form.wholeDiff) && (
        <>
          <FormField label={t("fields.file")} htmlFor={ids.file} error={errors.expected_file}>
            <SelectInput
              id={ids.file}
              value={form.file}
              onChange={(file) => onChange({ file })}
              options={fileOptions}
              {...aria("expected_file", ids.file)}
            />
          </FormField>
          <div style={s.lines}>
            <FormField label={t("fields.startLine")} htmlFor={ids.start} error={errors.expected_start_line}>
              <TextInput
                id={ids.start}
                mono
                inputMode="numeric"
                value={form.startLine}
                onChange={(startLine) => onChange({ startLine })}
                {...aria("expected_start_line", ids.start)}
              />
            </FormField>
            <FormField label={t("fields.endLine")} htmlFor={ids.end} error={errors.expected_end_line}>
              <TextInput
                id={ids.end}
                mono
                inputMode="numeric"
                value={form.endLine}
                onChange={(endLine) => onChange({ endLine })}
                {...aria("expected_end_line", ids.end)}
              />
            </FormField>
          </div>
        </>
      )}
    </>
  );
}
