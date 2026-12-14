/* ConfigChanges — what differs between the two runs besides the prompt text.
   "No configuration changes" is claimed only when the prompts are identical too. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { EvalConfigChange } from "@devdigest/shared";
import { s } from "./styles";

function changeValues(c: EvalConfigChange): Record<string, string | number> {
  switch (c.kind) {
    case "provider":
    case "model":
    case "strategy":
      return { from: c.from, to: c.to };
    case "skill_added":
    case "skill_removed":
      return { name: c.name, version: c.version };
    case "skill_version":
      return { name: c.name, from: c.from, to: c.to };
    case "skills_reordered":
      return {};
  }
}

export function ConfigChanges({ changes, promptsIdentical }: { changes: EvalConfigChange[]; promptsIdentical: boolean }) {
  const t = useTranslations("eval.compare.configChanges");

  // Only the prompt changed: the prompt diff above already says so.
  if (changes.length === 0 && !promptsIdentical) return null;

  return (
    <section aria-label={t("title")} style={s.section}>
      <SectionLabel icon="Settings">{t("title")}</SectionLabel>
      {changes.length === 0 ? (
        <p style={s.none}>{t("none")}</p>
      ) : (
        <ul style={s.list}>
          {changes.map((c, i) => (
            <li key={i}>{t(c.kind, changeValues(c))}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
