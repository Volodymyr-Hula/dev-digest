/* AgentPickerRow — one agent in the run picker: checkbox, name, "disabled" mark, estimate. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox, Icon } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { formatEstimate } from "@/lib/run-estimates";
import { s } from "./styles";

export function AgentPickerRow({
  agent,
  checked,
  durationMs,
  onToggle,
}: {
  agent: Agent;
  checked: boolean;
  /** Estimated duration of one run; null when the agent has no past run. */
  durationMs: number | null;
  onToggle: () => void;
}) {
  const t = useTranslations("prReview");
  return (
    <li style={s.row}>
      <Checkbox
        checked={checked}
        onChange={onToggle}
        label={
          <span style={s.content}>
            <Icon.Cpu size={14} style={s.icon} />
            <span style={s.name} title={agent.name}>
              {agent.name}
            </span>
            {!agent.enabled && <span style={s.disabled}>{t("runReview.disabled")}</span>}
            <span className="mono tnum" style={s.estimate}>
              {durationMs == null
                ? t("runReview.noEstimate")
                : t("runReview.estimate", { duration: formatEstimate(durationMs, null).duration })}
            </span>
          </span>
        }
      />
    </li>
  );
}
