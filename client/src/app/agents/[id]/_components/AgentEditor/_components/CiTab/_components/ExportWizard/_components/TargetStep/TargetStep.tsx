"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Icon, SelectInput } from "@devdigest/ui";
import type { Agent, Repo } from "@devdigest/shared";
import { s } from "./styles";

export function TargetStep({
  agentId,
  provider,
  providerOk,
  repos,
  reposError,
  repo,
  onRepo,
}: {
  agentId: string;
  provider: Agent["provider"];
  providerOk: boolean;
  repos: Repo[] | undefined;
  reposError: boolean;
  repo: string;
  onRepo: (fullName: string) => void;
}) {
  const t = useTranslations("ci.exportWizard");
  const options = [
    ...(repo === "" ? [{ value: "", label: t("repoPlaceholder") }] : []),
    ...(repos ?? []).map((r) => ({ value: r.full_name, label: r.full_name })),
  ];

  return (
    <div style={s.wrap}>
      <section aria-label={t("targets.label")} style={s.card}>
        <div style={s.cardHead}>
          <span style={s.cardIcon}>
            <Icon.Workflow size={18} aria-hidden="true" />
          </span>
          <span style={s.cardTitle}>{t("targets.gha")}</span>
          <Badge color="var(--accent-text)" bg="var(--accent-bg)" style={s.badge}>
            {t("recommended")}
          </Badge>
        </div>
        <div style={s.muted}>{t("targets.ghaDesc")}</div>
      </section>

      <label style={s.field}>
        <span style={s.label}>{t("repoLabel")}</span>
        <SelectInput value={repo} onChange={onRepo} options={options} />
        <span style={s.muted}>{t("repoHint")}</span>
      </label>
      {repos?.length === 0 && <p style={s.muted}>{t("noRepos")}</p>}
      {reposError && (
        <p role="alert" style={s.error}>
          {t("reposError")}
        </p>
      )}

      {!providerOk && (
        <div role="alert" style={s.notice}>
          <div style={s.cardTitle}>{t("providerTitle")}</div>
          <p style={s.noticeBody}>{t("providerBody", { provider })}</p>
          <Link href={`/agents/${agentId}?tab=config`} style={s.link}>
            {t("providerAction")}
          </Link>
        </div>
      )}
    </div>
  );
}
