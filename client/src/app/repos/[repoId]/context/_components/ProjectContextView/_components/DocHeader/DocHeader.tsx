/* DocHeader — the open doc's path, type and ≈ tokens, and who uses it: agents
   (attached directly or through an enabled skill) and skills, as links to their Context tabs. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { ProjectDoc, ProjectDocUsage, ProjectDocUser } from "@devdigest/shared";
import { s } from "./styles";

export interface DocHeaderProps {
  path: string;
  /** Undefined when ?doc= names a path that is not listed. */
  doc: ProjectDoc | undefined;
  usage: ProjectDocUsage | undefined;
  usageState: "loading" | "error" | "ready";
}

function UserLinks({ label, base, users }: { label: string; base: "agents" | "skills"; users: ProjectDocUser[] }) {
  if (users.length === 0) return null;
  return (
    <span style={s.group}>
      <span>{label}:</span>
      {users.map((u) => (
        <Link key={u.id} href={`/${base}/${u.id}?tab=context`} style={s.link}>
          {u.name}
        </Link>
      ))}
    </span>
  );
}

export function DocHeader({ path, doc, usage, usageState }: DocHeaderProps) {
  const t = useTranslations("projectContext");
  const agents = usage?.agents ?? [];
  const skills = usage?.skills ?? [];
  return (
    <header style={s.header}>
      <div style={s.row}>
        <h2 className="mono" style={s.path}>
          {path}
        </h2>
        {doc && (
          <>
            <Badge color="var(--accent)">{t(`row.type.${doc.type}`)}</Badge>
            <span className="tnum" style={s.muted}>
              {t("row.tokens", { count: doc.tokens })}
            </span>
          </>
        )}
      </div>
      {usageState === "error" && <p style={s.usage}>{t("page.usageError")}</p>}
      {usageState === "ready" &&
        (agents.length + skills.length === 0 ? (
          <p style={s.usage}>{t("page.unused")}</p>
        ) : (
          <div style={s.usage}>
            <span>{t("page.usageLabel")}</span>
            <UserLinks label={t("page.usedByAgents", { count: agents.length })} base="agents" users={agents} />
            <UserLinks label={t("page.usedBySkills", { count: skills.length })} base="skills" users={skills} />
          </div>
        ))}
    </header>
  );
}
