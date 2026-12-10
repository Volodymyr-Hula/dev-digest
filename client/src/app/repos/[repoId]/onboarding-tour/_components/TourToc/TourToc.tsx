/* TourToc — the "On this page" navigation: one anchor per section card. A click
   scrolls the card into view and sets the URL fragment without adding history;
   the current section follows the scroll position (useActiveSection). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SECTION_IDS, type SectionId } from "@/app/repos/[repoId]/onboarding-tour/constants";
import { useActiveSection } from "./useActiveSection";
import { s } from "./styles";

export function TourToc() {
  const t = useTranslations("onboarding");
  const active = useActiveSection(SECTION_IDS);

  const go = (e: React.MouseEvent, id: SectionId) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", `#${id}`);
  };

  return (
    <nav aria-label={t("toc.label")} style={s.nav}>
      <div style={s.label}>{t("toc.label")}</div>
      <ul style={s.list}>
        {SECTION_IDS.map((id) => (
          <li key={id}>
            <a
              href={`#${id}`}
              onClick={(e) => go(e, id)}
              aria-current={active === id ? "location" : undefined}
              style={{ ...s.link, ...(active === id ? s.linkActive : null) }}
            >
              {t(`sections.${id}`)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
