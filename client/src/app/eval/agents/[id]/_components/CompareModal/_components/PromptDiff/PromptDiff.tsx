/* PromptDiff — line diff of the two system prompts; +/- text markers, plain text only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import { lineDiff } from "@/lib/line-diff";
import { s } from "./styles";

const MARKERS = { same: " ", added: "+", removed: "-" } as const;

export function PromptDiff({ basePrompt, targetPrompt }: { basePrompt: string; targetPrompt: string }) {
  const t = useTranslations("eval.compare.promptDiff");
  const identical = basePrompt === targetPrompt;
  const lines = React.useMemo(() => (identical ? [] : lineDiff(basePrompt, targetPrompt)), [identical, basePrompt, targetPrompt]);

  return (
    <section aria-label={t("title")} style={s.section}>
      <SectionLabel icon="FileText">{t("title")}</SectionLabel>
      {identical ? (
        <p style={s.identical}>{t("identical")}</p>
      ) : (
        <>
          <ul style={s.legend}>
            <li>
              <span aria-hidden="true">{MARKERS.removed} </span>
              {t("removed")}
            </li>
            <li>
              <span aria-hidden="true">{MARKERS.added} </span>
              {t("added")}
            </li>
          </ul>
          <div className="mono" style={s.box}>
            {lines.map((line, i) => (
              <div key={i} style={s.line(line.type)}>
                <span style={s.mark(line.type)}>{MARKERS[line.type]}</span>
                <span style={s.text}>{line.text}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
