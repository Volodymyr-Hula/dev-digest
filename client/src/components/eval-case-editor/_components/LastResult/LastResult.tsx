"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { EvalCaseResult, EvalFinding } from "@devdigest/shared";
import { formatUsd } from "@/lib/format";
import { formatSeconds } from "@/components/eval-case-editor/helpers";
import { OUTCOME_TONE, STATUS_TONE } from "./constants";
import { s } from "./styles";

/** One finding of a trial. Every string comes from the model or the diff and renders as plain text. */
function FindingItem({ finding }: { finding: EvalFinding }) {
  const t = useTranslations("eval.caseEditor.lastResult");
  const tone = OUTCOME_TONE[finding.outcome];
  return (
    <li style={s.finding}>
      <div style={s.findingHead}>
        <Badge color={tone.color} bg={tone.bg}>
          {t(`outcomes.${finding.outcome}`)}
        </Badge>
        <Badge>{finding.severity}</Badge>
        <span className="mono" style={s.location}>
          {t("findingLocation", { file: finding.file, start: finding.start_line, end: finding.end_line })}
        </span>
      </div>
      <div style={s.findingTitle}>{finding.title}</div>
      <div style={s.rationale}>{finding.rationale}</div>
      {finding.outcome === "invalid_citation" && finding.drop_reason && (
        <div style={s.dropReason}>{t("dropReason", { reason: finding.drop_reason })}</div>
      )}
    </li>
  );
}

/** The result of the case's latest run: status, time, cost and every finding of every trial with its outcome. */
export function LastResult({ result }: { result: EvalCaseResult | null }) {
  const t = useTranslations("eval.caseEditor.lastResult");
  if (!result) return <div style={s.none}>{t("none")}</div>;

  const tone = STATUS_TONE[result.status];
  return (
    <section aria-label={t("heading")} style={s.box(tone)}>
      <div style={s.head}>
        <span style={s.status(tone)}>{t(`status.${result.status}`)}</span>
        <span className="tnum" style={s.meta}>
          {t("duration", { seconds: formatSeconds(result.duration_ms) })}
        </span>
        <span className="tnum" style={s.meta}>
          {formatUsd(result.cost_usd)}
        </span>
        {result.stale && <span style={s.stale}>{t("editedSinceLastRun")}</span>}
      </div>
      {result.error && <div style={s.error}>{t("caseError", { message: result.error })}</div>}
      {result.trials.map((trial) => (
        <div key={trial.index} style={s.trial}>
          <div style={s.trialTitle}>{t("trial", { index: trial.index + 1 })}</div>
          {trial.error && <div style={s.error}>{t("trialError", { message: trial.error })}</div>}
          {!trial.error && trial.findings.length === 0 && <div style={s.none}>{t("noFindings")}</div>}
          {trial.findings.length > 0 && (
            <ul style={s.list}>
              {trial.findings.map((f, i) => (
                <FindingItem key={i} finding={f} />
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
