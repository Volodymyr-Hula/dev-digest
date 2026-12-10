/* ReviewFocus — where a reviewer should look first: `file:line — reason` items
   with the item count in the header. An item is a button that opens the file at
   that line in Files changed; a file outside the PR's diff shows a message
   instead. All model text is rendered as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { ReviewFocusItem } from "@devdigest/shared";
import { formatRef } from "@/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/PrBriefSection/helpers";
import { s } from "./styles";

interface ReviewFocusProps {
  items: ReviewFocusItem[];
  changedPaths: string[];
  onOpenFile: (file: string, line: number | null) => void;
}

export function ReviewFocus({ items, changedPaths, onOpenFile }: ReviewFocusProps) {
  const t = useTranslations("brief");
  const [notInDiff, setNotInDiff] = React.useState(false);

  const open = (item: ReviewFocusItem) => {
    if (changedPaths.includes(item.file)) {
      setNotInDiff(false);
      onOpenFile(item.file, item.line);
    } else {
      setNotInDiff(true);
    }
  };

  return (
    <section data-testid="brief-focus" aria-label={t("reviewFocus")} style={s.block}>
      <div style={s.header}>
        <span style={s.blockTitle}>{t("reviewFocus")}</span>
        <span data-testid="brief-focus-count">
          <Badge mono>{t("reviewFocusCount", { count: items.length })}</Badge>
        </span>
      </div>
      {items.length === 0 ? (
        <div style={s.muted}>{t("noFocus")}</div>
      ) : (
        <ul style={s.list}>
          {items.map((item, i) => {
            const ref = formatRef({ path: item.file, line: item.line, endLine: null });
            return (
              <li key={`${i}:${ref}`}>
                <button
                  type="button"
                  title={`${ref} — ${item.reason}`}
                  onClick={() => open(item)}
                  style={s.item}
                >
                  <span className="mono" style={s.ref}>
                    {ref}
                  </span>
                  {" — "}
                  {item.reason}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {notInDiff && (
        <div role="status" data-testid="focus-file-not-in-diff" style={s.notice}>
          {t("fileNotInDiff")}
        </div>
      )}
    </section>
  );
}
