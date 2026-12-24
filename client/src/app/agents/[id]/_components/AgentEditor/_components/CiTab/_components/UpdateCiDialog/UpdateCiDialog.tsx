"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox } from "@devdigest/ui";
import type { Agent, CiInstallation } from "@devdigest/shared";
import { FocusModal } from "@/components/focus-modal";
import { useSecretsStatus } from "@/lib/hooks/core";
import { isGithubUrl } from "@/lib/github-urls";
import { SETTINGS_HREF } from "./constants";
import { s } from "./styles";
import { useUpdateRun, type Outcome } from "./useUpdateRun";

export function UpdateCiDialog({
  agent,
  installations,
  onClose,
}: {
  agent: Agent;
  installations: CiInstallation[];
  onClose: () => void;
}) {
  const t = useTranslations("ci.updateDialog");
  const secrets = useSecretsStatus();
  const { outcomes, phase, run } = useUpdateRun(agent.id);
  // Preselected once: a finished update clears "outdated" and must not move the selection.
  const [selected, setSelected] = React.useState(
    () => new Set(installations.filter((i) => i.outdated).map((i) => i.id)),
  );

  const noToken = secrets.data?.github === false;
  const targets = installations.filter((i) => selected.has(i.id));
  const running = phase === "running";
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const footer = (
    <div style={s.footer}>
      {phase === "done" ? (
        <Button kind="primary" onClick={onClose}>
          {t("close")}
        </Button>
      ) : (
        <>
          <Button kind="secondary" onClick={onClose} disabled={running}>
            {t("cancel")}
          </Button>
          <Button
            kind="primary"
            onClick={() => void run(targets)}
            loading={running}
            disabled={targets.length === 0 || noToken}
          >
            {running ? t("updating") : t("confirm", { count: targets.length })}
          </Button>
        </>
      )}
    </div>
  );

  return (
    <FocusModal
      width={600}
      title={t("title")}
      subtitle={t("subtitle", { agentName: agent.name })}
      ariaLabel={t("title")}
      closeLabel={t("close")}
      onClose={() => {
        if (!running) onClose();
      }}
      footer={footer}
    >
      <div style={s.body}>
        <ul aria-label={t("listLabel")} style={s.list}>
          {installations.map((i) => (
            <li key={i.id} style={s.item}>
              <div style={s.itemHead}>
                <Checkbox
                  checked={selected.has(i.id)}
                  onChange={phase === "idle" ? () => toggle(i.id) : undefined}
                  label={<span className="mono">{i.repo}</span>}
                />
                <Badge color={i.outdated ? "var(--text-primary)" : "var(--text-muted)"}>
                  {i.outdated ? t("outdated") : t("upToDate")}
                </Badge>
              </div>
              <OutcomeLine outcome={outcomes[i.id]} />
            </li>
          ))}
        </ul>
        <p style={s.note}>{t("workflowNote")}</p>
        {noToken && (
          <p style={s.note}>
            {t("noToken")}{" "}
            <Link href={SETTINGS_HREF} style={s.link}>
              {t("noTokenAction")}
            </Link>
          </p>
        )}
      </div>
    </FocusModal>
  );
}

function OutcomeLine({ outcome }: { outcome: Outcome | undefined }) {
  const t = useTranslations("ci.updateDialog");
  if (!outcome) return null;
  return (
    <div role="status" style={outcome.state === "failed" ? s.failed : s.outcome}>
      {outcome.state === "failed" ? t("failed", { message: outcome.message }) : t(outcome.state)}
      {outcome.state === "succeeded" && isGithubUrl(outcome.prUrl) && (
        <a href={outcome.prUrl} target="_blank" rel="noopener noreferrer" style={s.link}>
          {t("openPr")}
        </a>
      )}
    </div>
  );
}
