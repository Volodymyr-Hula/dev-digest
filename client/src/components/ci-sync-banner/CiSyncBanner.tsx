"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { CiSyncResult } from "@devdigest/shared";
import { s } from "./styles";

/** What the last GitHub sync could not read. The stored data stays on the page either way. */
export function CiSyncBanner({ requestFailed, failed }: { requestFailed: boolean; failed: CiSyncResult["failed"] }) {
  const t = useTranslations("ci.sync");
  if (!requestFailed && failed.length === 0) return null;
  return (
    <div role="alert" style={s.banner}>
      <span style={s.title}>{requestFailed ? t("errorTitle") : t("failedTitle")}</span>
      {!requestFailed && (
        <ul style={s.list}>
          {failed.map((f) => (
            <li key={f.repo}>{t("failedRepo", { repo: f.repo, reason: f.reason })}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
