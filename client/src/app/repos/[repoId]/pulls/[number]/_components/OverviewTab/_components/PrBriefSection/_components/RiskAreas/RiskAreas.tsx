/* RiskAreas — the brief's risks as expandable rows. A row is a button
   (aria-expanded): title, kind icon, severity text and the first file ref;
   expanded it shows the explanation and every ref as a button that opens the
   file in Files changed. A ref to a file outside the PR's diff shows a message
   instead. All model text is rendered as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";
import { RISK_KIND_FALLBACK_ICON, RISK_KIND_ICON, SEVERITY_COLORS } from "@/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/PrBriefSection/constants";
import { formatRef, parseFileRef } from "@/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/PrBriefSection/helpers";
import { s } from "./styles";

interface RiskAreasProps {
  risks: Risk[];
  changedPaths: string[];
  onOpenFile: (file: string, line: number | null) => void;
}

export function RiskAreas({ risks, changedPaths, onOpenFile }: RiskAreasProps) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState<ReadonlySet<number>>(() => new Set());
  const [notInDiff, setNotInDiff] = React.useState(false);

  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const openRef = (ref: string) => {
    const { path, line } = parseFileRef(ref);
    if (changedPaths.includes(path)) {
      setNotInDiff(false);
      onOpenFile(path, line);
    } else {
      setNotInDiff(true);
    }
  };

  return (
    <section data-testid="brief-risks" aria-label={t("riskAreas")} style={s.block}>
      <div style={s.blockTitle}>{t("riskAreas")}</div>
      {risks.length === 0 ? (
        <div style={s.muted}>{t("noRisks")}</div>
      ) : (
        <ul style={s.list}>
          {risks.map((risk, i) => {
            const isOpen = open.has(i);
            const KindIcon = Icon[RISK_KIND_ICON[risk.kind.toLowerCase()] ?? RISK_KIND_FALLBACK_ICON];
            const sev = SEVERITY_COLORS[risk.severity];
            const firstRef = risk.file_refs[0];
            const panelId = `risk-panel-${i}`;
            return (
              <li key={`${i}:${risk.title}`} style={s.item}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  title={isOpen ? t("collapse", { title: risk.title }) : t("expand", { title: risk.title })}
                  onClick={() => toggle(i)}
                  style={s.row}
                >
                  <Icon.ChevronRight size={13} style={s.chevron(isOpen)} />
                  <KindIcon size={14} style={s.kindIcon} />
                  <span style={s.title} title={risk.title}>
                    {risk.title}
                  </span>
                  <Badge color={sev.color} bg={sev.bg}>
                    {t(`severity.${risk.severity}`)}
                  </Badge>
                  {firstRef && (
                    <span className="mono" style={s.firstRef} title={firstRef}>
                      {firstRef}
                    </span>
                  )}
                </button>
                {isOpen && (
                  <div id={panelId} style={s.panel}>
                    <p style={s.explanation}>{risk.explanation}</p>
                    <div style={s.refs}>
                      {risk.file_refs.length === 0 ? (
                        <span style={s.muted}>{t("noRefs")}</span>
                      ) : (
                        risk.file_refs.map((ref, j) => {
                          const label = formatRef(parseFileRef(ref));
                          return (
                            <button
                              key={`${j}:${ref}`}
                              type="button"
                              className="mono"
                              title={t("openFile", { ref: label })}
                              onClick={() => openRef(ref)}
                              style={s.refButton}
                            >
                              {label}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {notInDiff && (
        <div role="status" data-testid="risk-file-not-in-diff" style={s.notice}>
          {t("fileNotInDiff")}
        </div>
      )}
    </section>
  );
}
