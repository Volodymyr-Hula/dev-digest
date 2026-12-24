"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@devdigest/ui";

/** The stored runs could not be read: error text with a Retry button. */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("ci");
  return <ErrorState title={t("runs.loadErrorTitle")} retryLabel={t("runs.retry")} onRetry={onRetry} />;
}
