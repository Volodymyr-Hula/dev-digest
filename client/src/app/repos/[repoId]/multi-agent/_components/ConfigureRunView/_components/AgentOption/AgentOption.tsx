/* AgentOption — one agent card: checkbox, name, "disabled" mark, description, estimate. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox, Icon } from "@devdigest/ui";
import type { Agent, AgentRunEstimate } from "@devdigest/shared";
import { formatEstimate } from "@/lib/run-estimates";
import { s } from "./styles";

export function AgentOption({
  agent,
  checked,
  estimate,
  onToggle,
}: {
  agent: Agent;
  checked: boolean;
  estimate?: AgentRunEstimate;
  onToggle: () => void;
}) {
  const t = useTranslations("runs");
  const durationMs = estimate?.avg_duration_ms ?? null;
  const costUsd = estimate?.avg_cost_usd ?? null;
  return (
    <li style={checked ? s.cardChecked : s.card}>
      <Checkbox
        checked={checked}
        onChange={onToggle}
        label={
          <span style={s.content}>
            <span style={s.iconBox}>
              <Icon.Cpu size={16} />
            </span>
            <span style={s.text}>
              <span style={s.nameRow}>
                <span style={s.name}>{agent.name}</span>
                {!agent.enabled && <span style={s.disabled}>{t("configure.disabled")}</span>}
              </span>
              {agent.description && <span style={s.description}>{agent.description}</span>}
            </span>
            <span className="mono tnum" style={s.estimate}>
              {durationMs == null && costUsd == null
                ? t("configure.noEstimate")
                : t("configure.agentEstimate", formatEstimate(durationMs, costUsd))}
            </span>
          </span>
        }
      />
    </li>
  );
}
