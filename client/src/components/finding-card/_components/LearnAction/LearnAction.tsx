/* LearnAction — "Learn" button of an expanded FindingCard; reads "Learned" and is disabled once
   the finding has a memory entry. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { FindingRecord, FindingActionKind } from "@devdigest/shared";

export function LearnAction({
  f,
  pending,
  onAction,
}: {
  f: FindingRecord;
  pending?: boolean;
  onAction?: (action: FindingActionKind) => void;
}) {
  const t = useTranslations("prReview");
  const learned = !!f.memory_id;

  return (
    <Button kind="ghost" size="sm" disabled={pending || learned} onClick={() => onAction?.("learn")}>
      {learned ? t("finding.learned") : t("finding.learn")}
    </Button>
  );
}
