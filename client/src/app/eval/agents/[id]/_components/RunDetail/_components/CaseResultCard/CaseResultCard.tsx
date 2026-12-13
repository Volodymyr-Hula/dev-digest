"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { EvalCaseResult, EvalTrial } from "@devdigest/shared";
import { CASE_TONES, OUTCOME_TONES } from "./constants";
import { s } from "./styles";

function Trial({ trial }: { trial: EvalTrial }) {
  const t = useTranslations("eval.caseEditor.lastResult");
  return (
    <div style={s.trial}>
      <div style={s.trialHead}>
        <span>{t("trial", { index: trial.index + 1 })}</span>
        <span className="tnum" style={s.muted}>
          {t("duration", { seconds: (trial.duration_ms / 1000).toFixed(1) })}
        </span>
      </div>
      {trial.error && <div style={s.error}>{t("trialError", { message: trial.error })}</div>}
      {!trial.error && trial.findings.length === 0 && <div style={s.muted}>{t("noFindings")}</div>}
      {trial.findings.length > 0 && (
        <ul style={s.findings}>
          {trial.findings.map((f, i) => {
            const tone = OUTCOME_TONES[f.outcome];
            return (
              <li key={i} style={s.finding}>
                <div style={s.findingHead}>
                  <Badge color={tone.color} bg={tone.bg} icon={tone.icon}>
                    {t(`outcomes.${f.outcome}`)}
                  </Badge>
                  <span className="mono" style={s.location}>
                    {t("findingLocation", { file: f.file, start: f.start_line, end: f.end_line })}
                  </span>
                  <strong>{f.title}</strong>
                </div>
                <div style={s.rationale}>{f.rationale}</div>
                {f.drop_reason && <div style={s.drop}>{t("dropReason", { reason: f.drop_reason })}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** One case of a run: status, expectation, the diff it was run on and the findings of every trial. */
export function CaseResultCard({ result }: { result: EvalCaseResult }) {
  const t = useTranslations("eval");
  const tone = CASE_TONES[result.status];
  const passedTrials = result.trials.filter((x) => x.passed === true).length;
  const exp = result.expected_output;
  const expectation =
    "whole_diff" in exp
      ? t("evalsTab.expectation.must_not_flag_whole")
      : t(`evalsTab.expectation.${exp.type}`, { file: exp.file, start: exp.start_line, end: exp.end_line });

  return (
    <article style={s.card} aria-label={result.case_name}>
      <div style={s.head}>
        <h4 style={s.name}>{result.case_name}</h4>
        <Badge color={tone.color} bg={tone.bg} icon={tone.icon}>
          {t(`caseEditor.lastResult.status.${result.status}`)}
        </Badge>
        <span className="tnum" style={s.meta}>
          {t("agentDashboard.runDetail.trialsOfCase", { passed: passedTrials, total: result.trials.length })}
        </span>
      </div>
      <div style={s.expectation}>{expectation}</div>
      {result.error && <div style={s.error}>{t("agentDashboard.runDetail.caseError", { message: result.error })}</div>}
      <details>
        <summary style={s.summary}>{t("caseEditor.fields.diff")}</summary>
        <pre className="mono" style={s.pre}>
          {result.input_diff}
        </pre>
      </details>
      {result.trials.map((trial) => (
        <Trial key={trial.index} trial={trial} />
      ))}
    </article>
  );
}
