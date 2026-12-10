/* BriefHeader — title, refresh button, "outdated" badge, generation meta (model,
   tokens, cost, time) and the "Generated without: …" line of a stored brief. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, SectionLabel } from "@devdigest/ui";
import type { PrBrief } from "@devdigest/shared";
import { formatTokenCount, formatUsd } from "@/lib/format";
import { relativeTime } from "@/app/repos/[repoId]/pulls/helpers";
import { sha7 } from "@/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/PrBriefSection/helpers";
import { s } from "./styles";

interface BriefHeaderProps {
  /** The stored brief; null before the first generation (no refresh button, no meta). */
  brief: PrBrief | null;
  /** The stored brief was generated for an older head commit. */
  stale: boolean;
  /** A generate request is pending: the refresh button is disabled. */
  pending: boolean;
  onRefresh: () => void;
}

export function BriefHeader({ brief, stale, pending, onRefresh }: BriefHeaderProps) {
  const t = useTranslations("brief");
  const refresh = brief ? (
    <Button size="sm" kind="ghost" icon="RefreshCw" disabled={pending} onClick={onRefresh}>
      {t("refresh")}
    </Button>
  ) : undefined;

  return (
    <div>
      <SectionLabel icon="Sparkles" right={refresh}>
        {t("section.title")}
      </SectionLabel>
      {brief && (
        <div style={s.metaRow}>
          {stale && (
            <span data-testid="brief-outdated">
              <Badge icon="Clock" color="var(--warn)" bg="var(--warn-bg)">
                {t("outdated", { sha: sha7(brief.head_sha) })}
              </Badge>
            </span>
          )}
          <span data-testid="brief-meta" className="mono tnum" title={brief.generated_at} style={s.meta}>
            {t("meta", {
              model: brief.model,
              tokensIn: formatTokenCount(brief.tokens_in),
              tokensOut: formatTokenCount(brief.tokens_out),
              cost: formatUsd(brief.cost_usd),
              time: relativeTime(brief.generated_at),
            })}
          </span>
        </div>
      )}
      {brief && brief.missing_inputs.length > 0 && (
        <div data-testid="brief-missing" style={s.missing}>
          {t("missing.title", { list: brief.missing_inputs.map((k) => t(`missing.${k}`)).join(", ") })}
        </div>
      )}
    </div>
  );
}
