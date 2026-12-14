/* RunHistory — every set run of the period, newest first, in a horizontally scrollable table.
   Completed and partial runs can be ticked for "Compare" (exactly two). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, SectionLabel } from "@devdigest/ui";
import type { EvalRunRecord } from "@devdigest/shared";
import { EvalRunStatusBadge } from "@/components/eval-run-status";
import { METRICS, formatMetric, formatRunTime } from "@/lib/eval-format";
import { formatUsd } from "@/lib/format";
import { isComparable } from "@/app/eval/agents/[id]/helpers";
import { s } from "./styles";

const COLUMNS = [
  "select",
  "time",
  "status",
  "model",
  "promptVersion",
  "datasetVersion",
  "trials",
  "recall",
  "precision",
  "citation",
  "cases",
  "cost",
] as const;

interface RunHistoryProps {
  runs: EvalRunRecord[];
  selected: string[];
  onToggle: (runId: string) => void;
  onCompare: () => void;
  onOpen: (runId: string) => void;
}

export function RunHistory({ runs, selected, onToggle, onCompare, onOpen }: RunHistoryProps) {
  const th = useTranslations("eval.agentDashboard.history");
  const tc = useTranslations("eval.common");

  return (
    <section style={s.root} aria-label={th("title")}>
      <div style={s.header}>
        <div style={s.title}>
          <SectionLabel icon="History">{th("title")}</SectionLabel>
        </div>
        {selected.length !== 2 && runs.length > 0 && <span style={s.hint}>{th("selectTwoHint")}</span>}
        <Button kind="primary" icon="Activity" disabled={selected.length !== 2} onClick={onCompare}>
          {th("compare")}
        </Button>
      </div>

      {runs.length === 0 ? (
        <div style={{ ...s.scroller, ...s.empty }}>
          <div>{th("empty")}</div>
          <div style={s.emptyHint}>{th("emptyHint")}</div>
        </div>
      ) : (
        <div style={s.scroller}>
          <table style={s.table}>
            <thead>
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c} scope="col" style={s.th}>
                    {c === "select" ? <span style={s.hidden}>{th("columns.select")}</span> : th(`columns.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const time = formatRunTime(run.ran_at);
                const selectable = isComparable(run);
                return (
                  <tr key={run.id} data-run-id={run.id}>
                    <td style={s.td}>
                      <input
                        type="checkbox"
                        style={selectable ? s.checkbox : s.checkboxOff}
                        checked={selected.includes(run.id)}
                        disabled={!selectable}
                        aria-label={th("selectRun", { time })}
                        onChange={() => onToggle(run.id)}
                      />
                    </td>
                    <td style={s.td}>
                      <button type="button" style={s.timeButton} aria-label={th("openRun", { time })} onClick={() => onOpen(run.id)}>
                        {time}
                      </button>
                    </td>
                    <td style={s.td}>
                      <EvalRunStatusBadge status={run.status} />
                    </td>
                    <td style={s.td} className="mono">
                      {run.model}
                    </td>
                    <td style={s.td}>
                      <span style={s.cell}>
                        <span className="tnum">{tc("promptVersionValue", { version: run.agent_version })}</span>
                        {run.skills_changed && (
                          <span style={s.mark}>
                            <Icon.Wrench size={12} aria-hidden="true" /> {th("skillsChanged")}
                          </span>
                        )}
                      </span>
                    </td>
                    <td style={s.td} className="tnum">
                      {tc("datasetVersionValue", { version: run.dataset_version })}
                    </td>
                    <td style={s.td} className="tnum">
                      {run.trials}
                    </td>
                    {METRICS.map((m) => (
                      <td key={m} style={{ ...s.td, ...s.num }} className="tnum">
                        {formatMetric(run[m])}
                      </td>
                    ))}
                    <td style={{ ...s.td, ...s.num }} className="tnum">
                      {run.cases_passed}/{run.cases_total}
                    </td>
                    <td style={{ ...s.td, ...s.num }} className="tnum">
                      {formatUsd(run.cost_usd)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
