/* ExportWizard — export an agent to CI in four steps: Target, Preview, Configure, Install. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps } from "@devdigest/ui";
import type { Agent, CiInstallation } from "@devdigest/shared";
import { FocusModal } from "@/components/focus-modal";
import { ConfigureStep } from "./_components/ConfigureStep";
import { ConfirmDialog } from "./_components/ConfirmDialog";
import { InstallStep } from "./_components/InstallStep";
import { PreviewStep } from "./_components/PreviewStep";
import { TargetStep } from "./_components/TargetStep";
import { STEPS, WORKFLOW_MAX_CHARS } from "./constants";
import { s } from "./styles";
import { useExportWizard } from "./useExportWizard";

export function ExportWizard({
  agent,
  installations,
  onClose,
}: {
  agent: Agent;
  installations: CiInstallation[];
  onClose: () => void;
}) {
  const t = useTranslations("ci.exportWizard");
  const w = useExportWizard(agent, installations);
  const [confirmClose, setConfirmClose] = React.useState(false);

  const installing = w.exportCi.isPending;
  const result = w.exportCi.data;
  const problem =
    w.problem === null
      ? null
      : w.problem.kind === "length"
        ? t("workflowTooLong", { max: WORKFLOW_MAX_CHARS })
        : t("yamlError", { message: w.problem.message });
  const canContinue = [
    w.repo !== "",
    !!w.shown && !problem,
    w.triggers.length > 0 && !problem,
  ][w.step];
  const stepName = STEPS[w.step] ?? STEPS[0];

  const requestClose = () => {
    if (installing) return;
    if (w.edited !== null && !result) setConfirmClose(true);
    else onClose();
  };

  const footer = (
    <div style={s.footer}>
      {w.step > 0 && !result && (
        <Button kind="secondary" icon="ChevronLeft" onClick={w.back} disabled={installing}>
          {t("back")}
        </Button>
      )}
      <div style={s.spacer} />
      {result ? (
        <Button kind="primary" onClick={onClose}>
          {t("done")}
        </Button>
      ) : w.step === STEPS.length - 1 ? (
        <Button kind="primary" icon="Check" onClick={w.install} loading={installing}>
          {installing ? t("installing") : t("install")}
        </Button>
      ) : (
        (w.step > 0 || w.providerOk) && (
          <Button kind="primary" iconRight="ArrowRight" onClick={w.next} disabled={!canContinue}>
            {t("continue")}
          </Button>
        )
      )}
    </div>
  );

  return (
    <>
      <FocusModal
        width={840}
        title={t("title")}
        subtitle={t("subtitle", { agentName: agent.name })}
        ariaLabel={t("title")}
        closeLabel={t("close")}
        onClose={requestClose}
        footer={footer}
      >
        <div style={s.stepper}>
          <ExportWizardSteps step={w.step} labels={STEPS.map((key) => t(`steps.${key}`))} />
          <div style={s.stepOf} aria-live="polite">
            {t("stepOf", { step: w.step + 1, total: STEPS.length, name: t(`steps.${stepName}`) })}
          </div>
        </div>
        <div style={s.body}>
          {w.step === 0 && (
            <TargetStep
              agentId={agent.id}
              provider={agent.provider}
              providerOk={w.providerOk}
              repos={w.repos.data}
              reposError={w.repos.isError}
              repo={w.repo}
              onRepo={(repo) => w.change({ repo })}
            />
          )}
          {w.step === 1 && (
            <PreviewStep
              preview={w.shown}
              error={w.preview.error?.message ?? null}
              edited={w.edited}
              problem={problem}
              onEdit={w.editWorkflow}
              onRetry={() => void w.preview.refetch()}
            />
          )}
          {w.step === 2 && (
            <ConfigureStep
              triggers={w.triggers}
              postAs={w.postAs}
              shared={w.shared}
              slug={w.slug}
              onChange={w.change}
            />
          )}
          {w.step === 3 && (
            <InstallStep
              repo={w.repo}
              fileCount={w.shown?.files.length}
              delivery={w.delivery}
              noToken={w.noToken}
              installing={installing}
              error={w.exportCi.error?.message ?? null}
              result={result}
              onDelivery={w.setDelivery}
            />
          )}
        </div>
      </FocusModal>
      {w.pending && (
        <ConfirmDialog
          title={t("regenerateTitle")}
          body={t("regenerateBody")}
          cancelLabel={t("regenerateKeep")}
          confirmLabel={t("regenerateConfirm")}
          closeLabel={t("close")}
          onCancel={w.keepEdits}
          onConfirm={w.regenerate}
        />
      )}
      {confirmClose && (
        <ConfirmDialog
          title={t("discardTitle")}
          body={t("discardBody")}
          cancelLabel={t("discardKeep")}
          confirmLabel={t("discardConfirm")}
          closeLabel={t("close")}
          onCancel={() => setConfirmClose(false)}
          onConfirm={onClose}
        />
      )}
    </>
  );
}
