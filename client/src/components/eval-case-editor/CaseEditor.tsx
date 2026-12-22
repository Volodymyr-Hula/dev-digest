"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, FormField, Skeleton, TextInput, Textarea, Toggle, fieldErrorId } from "@devdigest/ui";
import type { EvalCase, EvalCaseResult } from "@devdigest/shared";
import { FocusModal } from "@/components/focus-modal";
import {
  useConfirmEvalCase,
  useCreateEvalCase,
  useEvalCase,
  useRunEvalCase,
  useUpdateEvalCase,
} from "@/lib/hooks/evals";
import { evalFieldError, isDiffTooLarge } from "@/lib/eval-format";
import { ExpectationFields } from "./_components/ExpectationFields";
import { LastResult } from "./_components/LastResult";
import {
  EMPTY_FORM,
  fieldKeyOf,
  formFromCase,
  invalidFields,
  isDirty,
  isOverLimit,
  latestResult,
  previewExpectation,
  toInput,
  type CaseForm,
  type FieldKey,
} from "./helpers";
import { s } from "./styles";

const MODAL_WIDTH = 1100;

export interface CaseEditorProps {
  /** Owner of a new case; an existing case knows its owner. */
  agentId?: string;
  agentName?: string;
  /** null opens an empty new case. */
  caseId: string | null;
  onClose: () => void;
}

/**
 * Create or edit one eval case. A new case stays open after its first save: the editor keeps the
 * returned id, so the next save is a PUT and "Run case" works.
 */
export function CaseEditor({ agentId, agentName, caseId, onClose }: CaseEditorProps) {
  const t = useTranslations("eval");
  const [savedId, setSavedId] = React.useState(caseId);
  const query = useEvalCase(savedId);

  // Until the case has loaded there is no form; a later refetch never takes the form away again.
  if (savedId && !query.data) {
    return (
      <FocusModal
        width={MODAL_WIDTH}
        title={t("caseEditor.titleEdit", { name: "" })}
        subtitle={agentName}
        ariaLabel={t("caseEditor.dialogLabel")}
        closeLabel={t("caseEditor.closeLabel")}
        onClose={onClose}
      >
        {query.isError ? (
          <ErrorState
            body={t("common.loadError")}
            retryLabel={t("common.retry")}
            onRetry={() => query.refetch()}
          />
        ) : (
          <div style={s.loading} role="status" aria-label={t("common.loading")}>
            <Skeleton height={36} />
            <Skeleton height={180} />
            <Skeleton height={36} />
          </div>
        )}
      </FocusModal>
    );
  }

  return (
    <CaseEditorForm
      agentId={agentId}
      agentName={agentName}
      savedId={savedId}
      saved={query.data ?? null}
      onSaved={setSavedId}
      onClose={onClose}
    />
  );
}

interface FormProps {
  agentId?: string;
  agentName?: string;
  savedId: string | null;
  /** Live server copy of the case; used for status and last result only, never for the inputs. */
  saved: EvalCase | null;
  onSaved: (id: string) => void;
  onClose: () => void;
}

function CaseEditorForm({ agentId, agentName, savedId, saved, onSaved, onClose }: FormProps) {
  const t = useTranslations("eval.caseEditor");
  const idPrefix = React.useId();
  // The inputs are read from the case once; refetches must not overwrite what the user typed.
  const [initial] = React.useState<CaseForm>(() => (saved ? formFromCase(saved) : EMPTY_FORM));
  const [form, setForm] = React.useState<CaseForm>(initial);
  const [baseline, setBaseline] = React.useState<CaseForm>(initial);
  const [nameTouched, setNameTouched] = React.useState(false);
  const [rejected, setRejected] = React.useState<{ key: FieldKey; overLimit: boolean } | null>(null);
  const [runOnSave, setRunOnSave] = React.useState(false);
  const [ranResult, setRanResult] = React.useState<EvalCaseResult | null>(null);

  const create = useCreateEvalCase(agentId ?? "");
  const update = useUpdateEvalCase();
  const confirm = useConfirmEvalCase();
  const run = useRunEvalCase();

  const dirty = isDirty(form, baseline);
  const saving = create.isPending || update.isPending;
  const tooLarge = React.useMemo(() => isDiffTooLarge(form.diff), [form.diff]);
  const input = tooLarge ? null : toInput(form);
  const isDraft = saved?.status === "draft";

  const change = (patch: Partial<CaseForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setRejected(null);
  };

  const requestClose = () => {
    if (dirty && !window.confirm(t("unsaved.text"))) return;
    onClose();
  };

  const startRun = (id: string) => run.mutate(id, { onSuccess: setRanResult });

  const save = async () => {
    if (!input || saving) return;
    const submitted = form;
    setRejected(null);
    try {
      const result = savedId
        ? await update.mutateAsync({ id: savedId, input })
        : await create.mutateAsync(input);
      setBaseline(submitted);
      if (!savedId) onSaved(result.id);
      if (runOnSave) startRun(result.id);
    } catch (err) {
      // The global toast already shows the message; only a named field gets an inline error.
      const key = fieldKeyOf(evalFieldError(err));
      if (key) setRejected({ key, overLimit: isOverLimit(err) });
    }
  };

  // Messages per field: the client guard first, a rejected save on top.
  const errors: Partial<Record<FieldKey, string>> = {};
  for (const key of invalidFields(form, nameTouched)) errors[key] = t(`errors.${key}`);
  if (tooLarge) errors.input_diff = t("errors.overLimit");
  if (rejected) errors[rejected.key] = rejected.overLimit ? t("errors.overLimit") : t(`errors.${rejected.key}`);
  const aria = (key: FieldKey, id: string) =>
    key in errors ? { invalid: true, "aria-describedby": fieldErrorId(id) } : {};

  const id = (name: string) => `${idPrefix}-${name}`;
  const lastResult = latestResult(saved?.last_result ?? null, ranResult);
  const runDisabled = dirty || saving || run.isPending || !savedId;

  return (
    <FocusModal
      width={MODAL_WIDTH}
      title={savedId ? t("titleEdit", { name: baseline.name }) : t("titleNew")}
      subtitle={agentName}
      ariaLabel={t("dialogLabel")}
      closeLabel={t("closeLabel")}
      onClose={requestClose}
      footer={
        <div style={s.footer}>
          <label style={s.runOnSave} title={t("runOnSaveHint")}>
            <Toggle on={runOnSave} onChange={setRunOnSave} label={t("runOnSave")} />
            {t("runOnSave")}
          </label>
          <div style={s.spacer} />
          <Button kind="ghost" onClick={requestClose}>
            {t("cancel")}
          </Button>
          <Button
            kind="secondary"
            icon="Play"
            disabled={runDisabled}
            title={dirty ? t("runDisabledUnsaved") : undefined}
            onClick={() => savedId && startRun(savedId)}
          >
            {run.isPending ? t("running") : t("runCase")}
          </Button>
          <Button kind="primary" icon="Check" disabled={!input || saving} onClick={save}>
            {saving ? t("saving") : t("save")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <div style={s.form}>
          <FormField label={t("fields.name")} htmlFor={id("name")} error={errors.name}>
            <TextInput
              id={id("name")}
              aria-required
              mono
              value={form.name}
              onChange={(name) => change({ name })}
              onBlur={() => setNameTouched(true)}
              placeholder={t("fields.namePlaceholder")}
              {...aria("name", id("name"))}
            />
          </FormField>
          <FormField label={t("fields.diff")} htmlFor={id("diff")} error={errors.input_diff}>
            <Textarea
              id={id("diff")}
              mono
              rows={12}
              spellCheck={false}
              value={form.diff}
              onChange={(diff) => change({ diff })}
              placeholder={t("fields.diffPlaceholder")}
              {...aria("input_diff", id("diff"))}
            />
          </FormField>
          <FormField label={t("fields.prTitle")} htmlFor={id("title")}>
            <TextInput
              id={id("title")}
              value={form.prTitle}
              onChange={(prTitle) => change({ prTitle })}
              placeholder={t("fields.prTitlePlaceholder")}
            />
          </FormField>
          <FormField label={t("fields.prBody")} htmlFor={id("body")}>
            <Textarea
              id={id("body")}
              rows={4}
              value={form.prBody}
              onChange={(prBody) => change({ prBody })}
              placeholder={t("fields.prBodyPlaceholder")}
            />
          </FormField>
          <FormField label={t("fields.notes")} htmlFor={id("notes")}>
            <Textarea
              id={id("notes")}
              rows={3}
              value={form.notes}
              onChange={(notes) => change({ notes })}
              placeholder={t("fields.notesPlaceholder")}
            />
          </FormField>
          <ExpectationFields form={form} errors={errors} idPrefix={idPrefix} onChange={change} />
        </div>

        <div style={s.side}>
          {isDraft && saved && (
            <div style={s.notice} role="status">
              <span>{t("draftNotice")}</span>
              <Button
                kind="primary"
                size="sm"
                icon="Check"
                disabled={dirty || confirm.isPending}
                onClick={() => confirm.mutate(saved.id)}
              >
                {confirm.isPending ? t("confirming") : t("confirmDraft")}
              </Button>
            </div>
          )}
          <div>
            <div id={id("json")} style={s.sideHeading}>
              {t("expectationJson")}
            </div>
            <pre className="mono" style={s.json} aria-labelledby={id("json")} tabIndex={0}>
              {JSON.stringify(previewExpectation(form), null, 2)}
            </pre>
          </div>
          {savedId && (
            <div>
              <div style={s.sideHeading}>{t("lastResult.heading")}</div>
              <LastResult result={lastResult} />
            </div>
          )}
        </div>
      </div>
    </FocusModal>
  );
}
