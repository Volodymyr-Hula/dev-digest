/* ConflictGroup — one location: each agent's verdict and the original findings behind it.
   A verdict carries no reason: only what an agent actually reported is shown. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Markdown } from "@devdigest/ui";
import type { AgentColumn, Conflict, ConflictTake } from "@devdigest/shared";
import { SEV_COLOR, SEV_COLOR_FALLBACK } from "@/components/finding-card";
import { lineLabel, sortBySeverity } from "@/lib/findings";
import { severityKey } from "@/app/repos/[repoId]/multi-agent/[runId]/helpers";
import { s } from "./styles";

export function ConflictGroup({
  group,
  columns,
  onOpenFinding,
}: {
  group: Conflict;
  columns: AgentColumn[];
  onOpenFinding: (runId: string, findingId: string) => void;
}) {
  const t = useTranslations("runs");
  const location = `${group.file}:${lineLabel(group)}`;

  const verdictText = (verdict: ConflictTake["verdict"]) => {
    if (verdict === "ignored") return t("conflicts.didNotFlag");
    if (verdict === "no_result") return t("conflicts.noResult");
    return t(severityKey(verdict));
  };
  const color = (verdict: string) => SEV_COLOR[verdict] ?? SEV_COLOR_FALLBACK;
  const findingsOf = (take: ConflictTake) =>
    sortBySeverity(
      columns
        .find((c) => c.run_id === take.run_id)
        ?.findings.filter((f) => take.finding_ids.includes(f.id)) ?? [],
    );

  return (
    <article
      aria-label={t("conflicts.groupAria", { title: group.title, location })}
      style={s.card}
    >
      <div style={s.head}>
        <Icon.Code size={14} />
        <span className="mono" style={s.location} title={location}>
          {location}
        </span>
        <span style={s.title} title={group.title}>
          {group.title}
        </span>
        {group.is_conflict && <span style={s.conflict}>{t("conflicts.conflict")}</span>}
      </div>
      <div style={s.takes}>
        {group.takes.map((take) => (
          <div key={take.run_id} style={s.take}>
            <div style={s.persona} title={take.persona}>
              {take.persona}
            </div>
            <div style={s.verdict(color(take.verdict))}>
              <span aria-hidden style={s.dot(color(take.verdict))} />
              {verdictText(take.verdict)}
            </div>
            {findingsOf(take).map((f) => (
              <div key={f.id} style={s.finding}>
                <span style={s.severity(color(f.severity))}>{t(severityKey(f.severity))}</span>
                <button
                  type="button"
                  style={s.open}
                  title={f.title}
                  aria-label={t("conflicts.openFinding", { title: f.title })}
                  onClick={() => onOpenFinding(take.run_id, f.id)}
                >
                  {f.title}
                </button>
                <div style={s.prose}>
                  <Markdown>{f.rationale}</Markdown>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </article>
  );
}
