/* RunSteps — the How to run locally steps: number, command in monospace, the
   setup file it came from and a copy control that shows "Copied" for 2 s. A clipboard
   failure raises an error toast (not a mutation, so no global toast covers it).
   Commands are text only — nothing here executes them. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { OnboardingRunStep } from "@devdigest/shared";
import { useToast } from "@/lib/toast";
import { COPIED_MS } from "@/app/repos/[repoId]/onboarding-tour/constants";
import { s } from "./styles";

export function RunSteps({ steps }: { steps: OnboardingRunStep[] }) {
  const t = useTranslations("onboarding");
  const toast = useToast();
  const [copied, setCopied] = React.useState<number | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (index: number, command: string) => {
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      toast.error(t("toast.copyFailed"));
      return;
    }
    clearTimeout(timer.current);
    setCopied(index);
    timer.current = setTimeout(() => setCopied(null), COPIED_MS);
  };

  return (
    <ol style={s.list}>
      {steps.map((step, i) => {
        const isCopied = copied === i;
        return (
          <li key={`${i}:${step.command}`} style={s.row}>
            <span className="tnum" style={s.num} aria-hidden="true">
              {i + 1}
            </span>
            <div style={s.text}>
              <code className="mono" style={s.command}>
                {step.command}
              </code>
              <div className="mono" style={s.source}>
                {t("runSteps.source", { path: step.source_path })}
              </div>
            </div>
            <button
              type="button"
              aria-label={t("runSteps.copyCommand", { n: i + 1 })}
              onClick={() => copy(i, step.command)}
              style={s.copy}
            >
              {isCopied ? t("runSteps.copied") : <Icon.Copy size={14} aria-hidden="true" />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
