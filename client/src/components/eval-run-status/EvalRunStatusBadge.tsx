"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { EvalRunStatus } from "@devdigest/shared";
import { TONES } from "./styles";

/** Status of an eval set run: translated text plus an icon and a colour. */
export function EvalRunStatusBadge({ status }: { status: EvalRunStatus }) {
  const t = useTranslations("eval");
  const tone = TONES[status];
  return (
    <Badge color={tone.color} bg={tone.bg} icon={tone.icon}>
      {t(`status.${status}`)}
    </Badge>
  );
}
