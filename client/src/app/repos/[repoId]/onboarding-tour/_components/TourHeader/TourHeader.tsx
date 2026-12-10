/* TourHeader — page title, the "generated from index of N files · refreshed …"
   subtitle, and the actions: Regenerate (busy while a generation runs) and the
   Markdown export (copy / download). The subtitle and actions need a tour: without
   one only the title shows. A clipboard failure raises an error toast (AC-065). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { OnboardingTour } from "@devdigest/shared";
import { useToast } from "@/lib/toast";
import { onboardingFileName, toOnboardingMarkdown } from "@/lib/onboarding-markdown";
import { relativeAgo } from "@/app/repos/[repoId]/onboarding-tour/helpers";
import { s } from "./styles";

export function TourHeader({
  repoName,
  tour,
  generating,
  generateDisabled,
  onGenerate,
}: {
  /** `owner/name` of the repo (or a fallback while the repo list loads). */
  repoName: string;
  tour: OnboardingTour | null;
  /** A generation is queued or running (or being started). */
  generating: boolean;
  /** Generation is not possible (repo not indexed). */
  generateDisabled: boolean;
  onGenerate: () => void;
}) {
  const t = useTranslations("onboarding");
  const toast = useToast();

  const copyMarkdown = async () => {
    if (!tour) return;
    try {
      await navigator.clipboard.writeText(toOnboardingMarkdown(tour, repoName));
      toast.success(t("toast.copied"));
    } catch {
      toast.error(t("toast.copyFailed"));
    }
  };

  const downloadMarkdown = () => {
    if (!tour) return;
    const blob = new Blob([toOnboardingMarkdown(tour, repoName)], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = onboardingFileName(repoName);
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={s.header}>
      <div style={s.titleBlock}>
        <h1 style={s.title}>
          {t("page.headingPrefix")}
          <span className="mono" style={s.repo}>
            {repoName}
          </span>
        </h1>
        {tour && (
          <p style={s.subtitle}>
            {t("page.subtitle", {
              count: tour.meta.files_indexed,
              when: relativeAgo(tour.meta.generated_at),
            })}
          </p>
        )}
      </div>
      {tour && (
        <div style={s.actions}>
          <Button
            icon="RefreshCw"
            onClick={onGenerate}
            disabled={generateDisabled}
            loading={generating}
          >
            {generating ? t("actions.regenerating") : t("actions.regenerate")}
          </Button>
          <Button icon="Copy" onClick={copyMarkdown}>
            {t("actions.copyMarkdown")}
          </Button>
          <Button icon="ArrowDown" onClick={downloadMarkdown}>
            {t("actions.downloadMarkdown")}
          </Button>
        </div>
      )}
    </div>
  );
}
