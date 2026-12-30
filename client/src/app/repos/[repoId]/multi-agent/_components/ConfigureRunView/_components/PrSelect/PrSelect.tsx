/* PrSelect — the pull request of the run, as a native select (keyboard operable). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SelectInput } from "@devdigest/ui";
import type { PrMeta } from "@devdigest/shared";
import { s } from "./styles";

export function PrSelect({
  pulls,
  value,
  loading,
  onChange,
}: {
  /** Undefined until the list has loaded. */
  pulls: PrMeta[] | undefined;
  /** Number of the selected PR; "" when none is selected. */
  value: string;
  loading: boolean;
  onChange: (number: string) => void;
}) {
  const t = useTranslations("runs");
  const options = [
    { value: "", label: t(loading ? "configure.prLoading" : "configure.prPlaceholder") },
    ...(pulls ?? []).map((p) => ({
      value: String(p.number),
      label: t("configure.prItem", { number: String(p.number), title: p.title }),
    })),
  ];
  return (
    <div style={s.root}>
      <SelectInput
        aria-label={t("configure.prLabel")}
        mono={false}
        value={value}
        onChange={onChange}
        options={options}
      />
      {pulls && pulls.length === 0 && <p style={s.empty}>{t("configure.noPrs")}</p>}
    </div>
  );
}
