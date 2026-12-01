/* BlastTree — one collapsible node per changed symbol (highest rank first):
   its callers as `file:line` links pinned to the PR's head SHA, then endpoint
   chips and, separately, cron chips. The "top N" hint takes N from the
   response's `limits`, never from a constant. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

function ChipRow({ label, items, icon, testId }: { label: string; items: string[]; icon: "Globe" | "Clock"; testId: string }) {
  if (items.length === 0) return null;
  return (
    <div data-testid={testId} style={s.chips}>
      <span style={s.chipsLabel}>{label}</span>
      {items.map((item) => (
        <Badge key={item} mono icon={icon}>
          {item}
        </Badge>
      ))}
    </div>
  );
}

function BlastNode({
  item,
  limit,
  repoFullName,
  headSha,
}: {
  item: DownstreamImpact;
  limit: number | undefined;
  repoFullName: string | null;
  headSha: string | null | undefined;
}) {
  const t = useTranslations("blast");
  const [open, setOpen] = React.useState(true);

  return (
    <li data-testid="blast-node" data-symbol={item.symbol} style={s.node}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={t(open ? "collapse" : "expand", { symbol: item.symbol })}
        onClick={() => setOpen((o) => !o)}
        style={s.header}
      >
        <Icon.ChevronRight size={13} style={s.chevron(open)} />
        <span className="mono" style={s.symbol}>
          {item.symbol}
        </span>
        {item.file && <span style={s.file}>{item.file}</span>}
        <span style={s.count}>{t("callerCount", { count: item.callers.length })}</span>
      </button>
      {open && (
        <div style={s.body}>
          {item.callers.length === 0 && <div style={s.muted}>{t("noCallers")}</div>}
          {item.callers.length > 0 && (
            <ul style={s.callers}>
              {item.callers.map((c) => {
                const text = `${c.file}:${c.line}`;
                return (
                  <li key={`${c.file}:${c.line}:${c.name}`} data-testid="blast-caller" style={s.caller}>
                    <span className="mono" style={s.callerName}>
                      {c.name}
                    </span>
                    {repoFullName && headSha ? (
                      <a
                        className="mono"
                        href={githubBlobUrl(repoFullName, headSha, c.file, c.line)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={t("openOnGitHub", { file: c.file, line: c.line })}
                        style={s.link}
                      >
                        {text}
                      </a>
                    ) : (
                      <span className="mono">{text}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {item.callers_truncated && limit != null && (
            <div data-testid="blast-top-hint" style={s.hint}>
              {t("topHint", { limit })}
            </div>
          )}
          <ChipRow label={t("endpoints")} items={item.endpoints_affected} icon="Globe" testId="blast-endpoints" />
          <ChipRow label={t("crons")} items={item.crons_affected} icon="Clock" testId="blast-crons" />
        </div>
      )}
    </li>
  );
}

export function BlastTree({
  downstream,
  limit,
  repoFullName,
  headSha,
}: {
  /** Already ordered by the caller (rank desc). */
  downstream: DownstreamImpact[];
  /** `limits.max_callers_per_symbol` from the response. */
  limit: number | undefined;
  repoFullName: string | null;
  headSha: string | null | undefined;
}) {
  return (
    <ul data-testid="blast-tree" style={s.list}>
      {downstream.map((item) => (
        <BlastNode
          key={`${item.file ?? ""}|${item.symbol}`}
          item={item}
          limit={limit}
          repoFullName={repoFullName}
          headSha={headSha}
        />
      ))}
    </ul>
  );
}
