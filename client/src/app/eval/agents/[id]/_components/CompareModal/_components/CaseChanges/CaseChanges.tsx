/* CaseChanges — cases that regressed (pass → fail) or were fixed (fail → pass) between the runs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalCaseRef } from "@devdigest/shared";
import { s } from "./styles";

export function CaseChanges({ kind, cases }: { kind: "regressed" | "fixed"; cases: EvalCaseRef[] }) {
  const t = useTranslations(`eval.compare.${kind}`);

  return (
    <section aria-label={t("title")} style={s.section}>
      <h3 style={s.title}>
        {t("title")} ({cases.length})
      </h3>
      <p style={s.hint}>{t("hint")}</p>
      {cases.length === 0 ? (
        <p style={s.none}>{t("none")}</p>
      ) : (
        <ul style={s.list}>
          {cases.map((c) => (
            <li key={c.case_id}>{c.name}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
