"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { CiExport } from "@devdigest/shared";
import { DOCS_URL, SECRET_NAME, SETTINGS_HREF } from "./constants";
import { s } from "./styles";
import { isGithubUrl } from "@/lib/github-urls";

export function InstallStep({
  repo,
  fileCount,
  delivery,
  noToken,
  installing,
  error,
  result,
  onDelivery,
}: {
  repo: string;
  fileCount: number | undefined;
  delivery: "open_pr" | "files";
  noToken: boolean;
  installing: boolean;
  error: string | null;
  result: CiExport | undefined;
  onDelivery: (delivery: "open_pr" | "files") => void;
}) {
  const t = useTranslations("ci.exportWizard");

  if (result) {
    return (
      <div style={s.wrap}>
        <div role="status" style={s.success}>
          <Icon.Check size={16} aria-hidden="true" />
          {result.zip_base64 ? t("zipReady") : t("prReady")}
        </div>
        {isGithubUrl(result.pr_url) && (
          <a href={result.pr_url} target="_blank" rel="noopener noreferrer" style={s.link}>
            {t("openPr")}
          </a>
        )}
        <p style={s.text}>{t("secretNote", { key: SECRET_NAME, repo })}</p>
        <DocsLine prefix={t("docsPrefix")} label={t("docsLink")} />
      </div>
    );
  }

  return (
    <div style={s.wrap}>
      <div role="radiogroup" aria-label={t("installLabel")} style={s.options}>
        <label style={delivery === "open_pr" ? s.optionActive : s.option}>
          <input
            type="radio"
            name="ci-delivery"
            checked={delivery === "open_pr"}
            disabled={noToken || installing}
            onChange={() => onDelivery("open_pr")}
          />
          <span style={s.optionBody}>
            <span style={s.optionHead}>
              <Icon.GitPullRequest size={15} aria-hidden="true" />
              <span style={s.optionTitle}>{t("installPrTitle")}</span>
              <Badge color="var(--accent-text)" bg="var(--accent-bg)" style={s.badge}>
                {t("recommended")}
              </Badge>
            </span>
            {fileCount !== undefined && <span style={s.hint}>{t("installPrBody", { repo, count: fileCount })}</span>}
          </span>
        </label>
        <label style={delivery === "files" ? s.optionActive : s.option}>
          <input
            type="radio"
            name="ci-delivery"
            checked={delivery === "files"}
            disabled={installing}
            onChange={() => onDelivery("files")}
          />
          <span style={s.optionHead}>
            <Icon.Copy size={15} aria-hidden="true" />
            <span style={s.optionTitle}>{t("installZipTitle")}</span>
          </span>
          <span style={s.zipHint}>{t("installZipHint")}</span>
        </label>
      </div>
      {noToken && (
        <p style={s.text}>
          {t("noToken")}{" "}
          <Link href={SETTINGS_HREF} style={s.link}>
            {t("noTokenAction")}
          </Link>
        </p>
      )}
      {installing && (
        <div role="status" style={s.text}>
          {t("installing")}
        </div>
      )}
      {error && (
        <p role="alert" style={s.error}>
          {t("installError", { message: error })}
        </p>
      )}
      <DocsLine prefix={t("docsPrefix")} label={t("docsLink")} />
    </div>
  );
}

function DocsLine({ prefix, label }: { prefix: string; label: string }) {
  return (
    <p style={s.docs}>
      {prefix}{" "}
      <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" style={s.link}>
        {label}
      </a>
    </p>
  );
}
