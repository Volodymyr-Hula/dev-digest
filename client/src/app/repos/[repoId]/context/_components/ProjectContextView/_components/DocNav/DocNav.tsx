/* DocNav — the repo's docs as links (?doc=<path>) with a path filter. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared";
import { splitPath } from "./helpers";
import { s } from "./styles";

export interface DocNavProps {
  repoId: string;
  /** Docs that match the filter. */
  docs: ProjectDoc[];
  total: number;
  truncated: boolean;
  usedPaths: ReadonlySet<string>;
  selected: string;
  query: string;
  onQuery: (q: string) => void;
}

export function DocNav({ repoId, docs, total, truncated, usedPaths, selected, query, onQuery }: DocNavProps) {
  const t = useTranslations("projectContext");
  return (
    <nav style={s.nav} aria-label={t("picker.listLabel")}>
      <div style={s.header}>
        <h1 style={s.h1}>{t("page.heading")}</h1>
        <p style={s.muted}>{t("page.subtitle")}</p>
        <div style={s.filter}>
          <Icon.Search size={13} style={s.icon} />
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={t("picker.filterPlaceholder")}
            aria-label={t("picker.filterPlaceholder")}
            style={s.input}
          />
        </div>
      </div>
      {docs.length === 0 ? (
        <p role="status" style={s.empty}>
          {t("picker.noMatches", { query })}
        </p>
      ) : (
        <ul style={s.list}>
          {docs.map((d) => {
            const { dir, name } = splitPath(d.path);
            const active = d.path === selected;
            return (
              <li key={d.path}>
                <Link
                  href={`/repos/${repoId}/context?doc=${encodeURIComponent(d.path)}`}
                  scroll={false}
                  aria-current={active ? "true" : undefined}
                  title={d.path}
                  style={s.item(active)}
                >
                  <Icon.FileText size={14} style={s.icon} />
                  <span style={s.itemText}>
                    <span className="mono" style={s.name}>
                      {name}
                    </span>
                    <span className="mono" style={s.dir}>
                      {dir}
                    </span>
                  </span>
                  {usedPaths.has(d.path) && <span style={s.used}>{t("page.used")}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <div style={s.footer}>
        {t("page.count", { count: total })}
        {truncated && <div>{t("picker.truncatedList")}</div>}
      </div>
    </nav>
  );
}
