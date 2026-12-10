/* SpecsRead — the "Specs read" row: every injected doc path with its ≈ tokens,
   then the requested docs that were not injected (missing / unreadable /
   skipped for budget) with their status as text. Traces recorded before project
   context existed have no `entries`; they render from `specsRead` alone. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ProjectContextEntry } from "@devdigest/shared";
import { s } from "./styles";

const NOT_INJECTED = new Set<ProjectContextEntry["status"]>(["missing", "unreadable", "skipped_budget"]);

export function SpecsRead({ specsRead, entries }: { specsRead: string[]; entries?: ProjectContextEntry[] }) {
  const t = useTranslations("runs");
  const tokensOf = new Map((entries ?? []).map((e) => [e.path, e.tokens]));
  const notInjected = (entries ?? []).filter((e) => NOT_INJECTED.has(e.status));

  if (specsRead.length === 0 && notInjected.length === 0) {
    return <span style={s.none}>{t("trace.config.none")}</span>;
  }
  return (
    <div style={s.list}>
      {specsRead.map((path, i) => (
        <span key={`${path}:${i}`} style={s.item}>
          <span className="mono" style={s.path}>
            {path}
          </span>
          {tokensOf.has(path) && (
            <span className="tnum" style={s.tokens}>
              {t("trace.config.specTokens", { count: tokensOf.get(path) ?? 0 })}
            </span>
          )}
        </span>
      ))}
      {notInjected.map((e) => {
        const status = t(`trace.config.specStatus.${e.status}`);
        return (
          <span key={`${e.path}:${e.status}`} style={s.item}>
            <span className="mono" style={s.path}>
              {e.path}
            </span>
            <span style={s.status}>
              {e.reason ? t("trace.config.specStatusReason", { status, reason: e.reason }) : status}
            </span>
          </span>
        );
      })}
    </div>
  );
}
