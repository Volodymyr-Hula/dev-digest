/* RunNote — what an agent run that is not done has to say: waiting, in progress, or the stored
   error. No reason is invented: only a failed run without one says none was recorded. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentColumn } from "@devdigest/shared";
import { s } from "./styles";

export function RunNote({ column }: { column: AgentColumn }) {
  const t = useTranslations("runs");
  let text = column.error;
  if (column.status === "queued") text = t("column.queued");
  else if (column.status === "running") text = t("column.running");
  else if (column.status === "failed") text = column.error ?? t("column.noReason");

  return text ? <p style={s.note(column.status === "failed")}>{text}</p> : null;
}
