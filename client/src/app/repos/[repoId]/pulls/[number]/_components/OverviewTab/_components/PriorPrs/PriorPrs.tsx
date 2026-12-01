/* PriorPrs — earlier merged PRs that touched the same files as this one
   (`#N title · author · merged date` + the overlapping files). GitHub being
   unavailable is a degraded 200: show the reason's text, plus any history that
   still came back. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { usePriorPrs } from "@/lib/hooks";
import { githubPrUrl } from "@/lib/github-urls";
import { s } from "./styles";

export function PriorPrs({
  prId,
  repoFullName,
}: {
  prId: string | null;
  /** "owner/repo"; null until the repo is loaded (PR numbers then render as plain text). */
  repoFullName: string | null;
}) {
  const t = useTranslations("blast");
  const { data, isLoading, isError, refetch } = usePriorPrs(prId);

  if (!prId) return null;

  const frame = (children: React.ReactNode) => (
    <section data-testid="prior-prs" aria-label={t("priorPrs.title")}>
      <SectionLabel icon="History">{t("priorPrs.title")}</SectionLabel>
      {children}
    </section>
  );

  if (isLoading) {
    return frame(
      <div data-testid="prior-prs-loading" role="status" aria-label={t("priorPrs.loading")}>
        <Skeleton height={64} />
      </div>,
    );
  }

  if (isError || !data) {
    return frame(
      <ErrorState title={t("priorPrs.error")} onRetry={() => refetch()} retryLabel={t("retry")} />,
    );
  }

  return frame(
    <div style={s.panel}>
      {data.degraded && data.reason && (
        <div data-testid="prior-prs-degraded" data-reason={data.reason} role="note" style={s.notice}>
          {t(`priorPrs.degraded.${data.reason}`)}
        </div>
      )}
      {data.history.length === 0 && !data.degraded && (
        <div data-testid="prior-prs-empty" style={s.muted}>
          {t("priorPrs.empty")}
        </div>
      )}
      {data.history.length > 0 && (
        <ul style={s.list}>
          {data.history.map((p) => (
            <li key={p.pr_number} data-testid="prior-pr" style={s.item}>
              <div style={s.titleRow}>
                {repoFullName ? (
                  <a
                    className="mono"
                    href={githubPrUrl(repoFullName, p.pr_number)}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={s.numberLink}
                  >
                    #{p.pr_number}
                  </a>
                ) : (
                  <span className="mono" style={s.number}>
                    #{p.pr_number}
                  </span>
                )}
                <span style={s.title}>{p.title}</span>
              </div>
              <div style={s.meta}>
                {p.author} · {t("priorPrs.mergedAt", { date: p.merged_at.slice(0, 10) })}
              </div>
              {p.files_overlap.length > 0 && (
                <div className="mono" style={s.files}>
                  {t("priorPrs.overlap", { files: p.files_overlap.join(", ") })}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>,
  );
}
