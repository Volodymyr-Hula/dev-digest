/* TourEmptyState — no stored tour and no generation running: names the five
   sections and offers "Generate onboarding tour" (busy while a generation runs,
   disabled while the repo is not indexed). */
import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { SECTION_IDS } from "@/app/repos/[repoId]/onboarding-tour/constants";
import { s } from "./styles";

export function TourEmptyState({
  generating,
  disabled,
  onGenerate,
}: {
  /** A generation is queued or running. */
  generating: boolean;
  /** Generation is not possible (repo not indexed). */
  disabled: boolean;
  onGenerate: () => void;
}) {
  const t = useTranslations("onboarding");
  return (
    <div style={s.root}>
      <div style={s.iconBox} aria-hidden="true">
        <Icon.Workflow size={22} />
      </div>
      <div style={s.title}>{t("empty.title")}</div>
      <p style={s.body}>{t("empty.body")}</p>
      <ul style={s.list}>
        {SECTION_IDS.map((id) => (
          <li key={id}>{t(`sections.${id}`)}</li>
        ))}
      </ul>
      <Button kind="primary" icon="Sparkles" onClick={onGenerate} disabled={disabled} loading={generating}>
        {generating ? t("actions.generating") : t("actions.generate")}
      </Button>
    </div>
  );
}
