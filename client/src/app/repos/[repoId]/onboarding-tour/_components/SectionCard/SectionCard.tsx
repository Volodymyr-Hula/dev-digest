/* SectionCard — one collapsible tour section: header button (aria-expanded /
   aria-controls), decorative icon, and the body — or the "nothing grounded" text
   when the section holds no items. Expanded on first render; the id doubles as
   the URL fragment the table of contents links to. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, type IconName } from "@devdigest/ui";
import type { SectionId } from "@/app/repos/[repoId]/onboarding-tour/constants";
import { s } from "./styles";

export function SectionCard({
  id,
  icon,
  empty = false,
  emptyText,
  children,
}: {
  id: SectionId;
  icon: IconName;
  /** True when the section holds no items after grounding. */
  empty?: boolean;
  /** Replaces the default "Nothing grounded for this section" text. */
  emptyText?: string;
  children?: React.ReactNode;
}) {
  const t = useTranslations("onboarding");
  const [expanded, setExpanded] = React.useState(true);
  const Ico = Icon[icon];
  const titleId = `${id}-title`;
  const bodyId = `${id}-body`;

  return (
    <section id={id} aria-labelledby={titleId} style={s.card}>
      <h2 style={s.heading}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded((v) => !v)}
          style={s.header}
        >
          <span style={s.iconBox} aria-hidden="true">
            <Ico size={16} />
          </span>
          <span id={titleId} style={s.title}>
            {t(`sections.${id}`)}
          </span>
          <Icon.ChevronDown
            size={16}
            aria-hidden="true"
            style={{ ...s.chevron, transform: expanded ? "rotate(180deg)" : "none" }}
          />
        </button>
      </h2>
      <div id={bodyId} hidden={!expanded} style={s.body}>
        {empty ? <p style={s.empty}>{emptyText ?? t("section.empty")}</p> : children}
      </div>
    </section>
  );
}
