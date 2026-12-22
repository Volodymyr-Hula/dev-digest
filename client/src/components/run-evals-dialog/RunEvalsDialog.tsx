"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { FocusModal } from "@/components/focus-modal";
import { DEFAULT_EVAL_TRIALS, MAX_EVAL_TRIALS, MIN_EVAL_TRIALS } from "@/lib/eval-format";
import { totalExecutions } from "./helpers";
import { s } from "./styles";

const MODAL_WIDTH = 520;
const TRIAL_CHOICES = Array.from({ length: MAX_EVAL_TRIALS - MIN_EVAL_TRIALS + 1 }, (_, i) => MIN_EVAL_TRIALS + i);

export interface RunEvalsDialogProps {
  agents: { agentId: string; name: string; activeCases: number }[];
  /** True for "Run all agents": the title names no single agent. */
  allAgents?: boolean;
  pending: boolean;
  onConfirm: (trials: number) => void;
  onClose: () => void;
}

/**
 * Confirmation before a set run: the agents with their active cases, the trials per case and the
 * resulting number of model executions. It makes no request; the caller starts the run.
 */
export function RunEvalsDialog({ agents, allAgents = false, pending, onConfirm, onClose }: RunEvalsDialogProps) {
  const t = useTranslations("eval");
  const [trials, setTrials] = React.useState(DEFAULT_EVAL_TRIALS);
  const total = totalExecutions(agents, trials);
  const title = allAgents || agents.length !== 1 ? t("runDialog.titleAll") : t("runDialog.titleOne", { name: agents[0]!.name });

  return (
    <FocusModal
      width={MODAL_WIDTH}
      title={title}
      ariaLabel={t("runDialog.dialogLabel")}
      closeLabel={t("runDialog.closeLabel")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onClose}>
            {t("runDialog.cancel")}
          </Button>
          <Button kind="primary" icon="Play" onClick={() => onConfirm(trials)} disabled={pending || total === 0}>
            {pending ? t("runDialog.starting") : allAgents ? t("runDialog.confirmAll") : t("runDialog.confirm")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <div>
          <div style={s.heading}>{t("runDialog.agentsHeading")}</div>
          <ul style={s.list}>
            {agents.map((a) => (
              <li key={a.agentId} style={s.row}>
                <span>{a.name}</span>
                <span style={s.rowCases}>{t("runDialog.activeCases", { count: a.activeCases })}</span>
              </li>
            ))}
          </ul>
        </div>
        <fieldset style={s.fieldset}>
          <legend style={s.legend}>{t("runDialog.trialsLabel")}</legend>
          <p style={s.hint}>{t("runDialog.trialsHint")}</p>
          <div style={s.choices}>
            {TRIAL_CHOICES.map((n) => (
              <label key={n} style={s.choice(n === trials)}>
                <input
                  type="radio"
                  name="eval-trials"
                  value={n}
                  checked={n === trials}
                  onChange={() => setTrials(n)}
                  style={{ accentColor: "var(--accent)" }}
                />
                {n}
              </label>
            ))}
          </div>
        </fieldset>
        <div style={s.total} aria-live="polite">
          <span className="tnum" style={s.totalValue}>
            {t("runDialog.executions", { count: total })}
          </span>
          <span style={s.totalHint}>{t("runDialog.executionsHint")}</span>
        </div>
      </div>
    </FocusModal>
  );
}
