"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { EvalAlert } from "@devdigest/shared";
import { formatDrop } from "@/app/eval/agents/[id]/helpers";
import { s } from "./styles";

/** One metric that fell against the previous run: metric, drop in points (one decimal at most), prompt version. */
export function DropBanner({ alert }: { alert: EvalAlert }) {
  const t = useTranslations("eval");
  const [dismissed, setDismissed] = React.useState(false);
  if (dismissed) return null;
  return (
    <div role="status" style={s.root}>
      <Icon.AlertTriangle size={16} style={s.icon} aria-hidden="true" />
      <span style={s.text}>
        {t("agentDashboard.dropBanner.text", {
          metric: t(`common.metrics.${alert.metric}`),
          drop: formatDrop(alert.drop),
          version: alert.agent_version,
        })}
      </span>
      <Button kind="tertiary" size="sm" onClick={() => setDismissed(true)}>
        {t("agentDashboard.dropBanner.dismiss")}
      </Button>
    </div>
  );
}
