/* TargetNotice — shown on a target file card when the requested line is not in
   any rendered hunk. Its own component so the `brief` message namespace is read
   only when the notice is shown (shared components must not read it eagerly). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";

const NOTICE_STYLE: React.CSSProperties = {
  padding: "8px 14px",
  fontSize: 12.5,
  color: "var(--text-secondary)",
  background: "var(--warn-bg)",
  borderBottom: "1px solid var(--border)",
};

export function TargetNotice({ line }: { line: number }) {
  const t = useTranslations("brief");
  return (
    <div role="status" data-testid="target-notice" style={NOTICE_STYLE}>
      {t("lineNotInDiff", { line })}
    </div>
  );
}
