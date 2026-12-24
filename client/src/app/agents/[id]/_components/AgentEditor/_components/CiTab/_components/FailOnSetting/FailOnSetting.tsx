"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SelectInput } from "@devdigest/ui";
import type { Agent, CiFailOn } from "@devdigest/shared";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { FAIL_ON } from "./constants";
import { s } from "./styles";

/** The agent's single gate setting, shared with the Config tab. */
export function FailOnSetting({ agent, onSaved }: { agent: Agent; onSaved: () => void }) {
  const t = useTranslations("ci");
  const update = useUpdateAgent();
  const value = (update.isPending && update.variables?.patch.ci_fail_on) || agent.ci_fail_on;

  return (
    <div style={s.wrap}>
      <div style={s.select}>
        <span style={s.label} aria-hidden="true">
          {t("ciTab.failOnLabel")}
        </span>
        <SelectInput
          aria-label={t("ciTab.failOnLabel")}
          value={value}
          disabled={update.isPending}
          onChange={(next) =>
            update.mutate({ id: agent.id, patch: { ci_fail_on: next as CiFailOn } }, { onSuccess: onSaved })
          }
          options={FAIL_ON.map((key) => ({ value: key, label: t(`failOn.${key}`) }))}
        />
      </div>
      <p style={s.hint}>{t("ciTab.failOnHint")}</p>
    </div>
  );
}
