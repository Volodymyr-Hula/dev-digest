/* DegradedBadge — why the blast radius is best-effort (reason → text from the
   degraded matrix; a generic text when the server gave no reason) plus, for the reasons a resync can fix, a resync button.
   The button POSTs /repos/:id/resync; `onResynced` lets the panel start
   watching the index state. A failed resync is toasted by the global
   MutationCache.onError. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { BlastDegradedReason } from "@devdigest/shared";
import { useResyncRepoIntel } from "@/lib/hooks";
import { RESYNCABLE_REASONS } from "./constants";
import { s } from "./styles";

export function DegradedBadge({
  reason,
  repoId,
  watching,
  onResynced,
}: {
  /** `undefined` when the server flagged `degraded` without a reason. */
  reason: BlastDegradedReason | undefined;
  repoId: string;
  /** True while the panel polls the index state after a resync. */
  watching: boolean;
  onResynced: () => void;
}) {
  const t = useTranslations("blast");
  const resync = useResyncRepoIntel(repoId);
  const busy = resync.isPending || watching;
  const canResync = reason !== undefined && RESYNCABLE_REASONS.includes(reason);

  return (
    <div data-testid="blast-degraded" data-reason={reason} style={s.row}>
      <Badge icon="AlertTriangle" color="var(--warn)" bg="var(--warn-bg)" style={s.badge}>
        {t(`degraded.${reason ?? "unknown"}`)}
      </Badge>
      {canResync && (
        <Button
          size="sm"
          kind="secondary"
          icon="RefreshCw"
          loading={busy}
          onClick={() => resync.mutate(undefined, { onSuccess: onResynced })}
        >
          {busy ? t("resyncing") : t("resync")}
        </Button>
      )}
    </div>
  );
}
