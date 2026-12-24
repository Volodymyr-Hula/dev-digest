"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@devdigest/ui";
import type { CiPostAs, CiTrigger } from "@devdigest/shared";
import { POST_AS, TRIGGERS } from "./constants";
import { s } from "./styles";

export function ConfigureStep({
  triggers,
  postAs,
  shared,
  slug,
  onChange,
}: {
  triggers: CiTrigger[];
  postAs: CiPostAs;
  /** Other agents are installed in the target repository. */
  shared: boolean;
  slug: string | undefined;
  onChange: (change: { triggers?: CiTrigger[]; postAs?: CiPostAs }) => void;
}) {
  const t = useTranslations("ci.exportWizard");
  const toggle = (trigger: CiTrigger) =>
    onChange({ triggers: TRIGGERS.filter((k) => (k === trigger ? !triggers.includes(k) : triggers.includes(k))) });

  return (
    <div style={s.wrap}>
      <fieldset style={s.group}>
        <legend style={s.legend}>{t("triggerLabel")}</legend>
        {TRIGGERS.map((trigger) => (
          <Checkbox
            key={trigger}
            checked={triggers.includes(trigger)}
            onChange={() => toggle(trigger)}
            label={
              <span>
                <span className="mono" style={s.name}>
                  {t(`triggers.${trigger}`)}
                </span>{" "}
                <span style={s.desc}>{t(`triggers.${trigger}Desc`)}</span>
              </span>
            }
          />
        ))}
        {triggers.length === 0 && (
          <p role="alert" style={s.error}>
            {t("triggerRequired")}
          </p>
        )}
        {shared && <p style={s.desc}>{t("triggersShared")}</p>}
      </fieldset>

      <fieldset style={s.group}>
        <legend style={s.legend}>{t("postResultsLabel")}</legend>
        {POST_AS.map((key) => (
          <label key={key} style={s.option}>
            <input type="radio" name="ci-post-as" checked={postAs === key} onChange={() => onChange({ postAs: key })} />
            <span>
              <span style={s.name}>{t(`postAs.${key}`)}</span> <span style={s.desc}>{t(`postAs.${key}Desc`)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {slug && (
        <div style={s.note}>
          <div style={s.name}>{t("blockMergeTitle")}</div>
          <p style={s.desc}>{t("blockMergeBody", { check: `DevDigest review (${slug})` })}</p>
        </div>
      )}
    </div>
  );
}
