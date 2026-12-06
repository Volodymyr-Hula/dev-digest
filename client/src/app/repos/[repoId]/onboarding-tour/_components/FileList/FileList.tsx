/* FileList — the Critical paths rows: file icon, path, one-line reason and an
   "Open" link to the file on GitHub at the tour's indexed sha (new tab). */
import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { OnboardingFileItem } from "@devdigest/shared";
import { fileUrl } from "@/app/repos/[repoId]/onboarding-tour/helpers";
import { PathLink } from "../PathLink";
import { s } from "./styles";

export function FileList({
  items,
  repoFullName,
  sha,
}: {
  items: OnboardingFileItem[];
  /** `owner/name`, null while unknown (no links then). */
  repoFullName: string | null;
  /** Indexed commit the tour was built from, null when unknown (no links then). */
  sha: string | null;
}) {
  const t = useTranslations("onboarding");
  return (
    <ul style={s.list}>
      {items.map((item, i) => {
        const href = fileUrl(repoFullName, sha, item.path);
        return (
          <li key={`${i}:${item.path}`} style={s.row}>
            <Icon.FileText size={14} aria-hidden="true" style={s.icon} />
            <div style={s.pathCell}>
              <PathLink path={item.path} href={href} />
            </div>
            <span style={s.reason}>{item.reason}</span>
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("files.openFile", { path: item.path })}
                style={s.open}
              >
                {t("files.open")}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
