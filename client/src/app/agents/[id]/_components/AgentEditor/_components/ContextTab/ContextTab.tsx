/* ContextTab — repo docs attached to this agent. Own paths are edited in the
   shared picker (autosaved, not versioned); docs inherited from linked skills
   are listed read-only, and the ≈ total is what the next run would inject. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { PROJECT_CONTEXT_LIMITS, ProjectDocsPicker, estimateInjection } from "@/components/project-docs-picker";
import { useAgentContext, useProjectDocs, useSetAgentContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { estimateNotes } from "./helpers";
import { s } from "./styles";

export function ContextTab({ agent }: { agent: Agent }) {
  const t = useTranslations("projectContext");
  const tCommon = useTranslations("common");
  const ctx = useAgentContext(agent.id);
  const save = useSetAgentContext(agent.id);
  const { repoId } = useActiveRepo();
  const docs = useProjectDocs(repoId);

  if (ctx.isLoading) {
    return (
      <div style={s.wrap} role="status" aria-label={t("picker.loading")}>
        <Skeleton height={160} />
      </div>
    );
  }
  if (ctx.isError || !ctx.data) {
    return (
      <ErrorState
        title={t("agent.loadErrorTitle")}
        body={t("agent.loadErrorBody")}
        retryLabel={tCommon("actions.retry")}
        onRetry={() => ctx.refetch()}
      />
    );
  }

  const { paths, inherited } = ctx.data;
  const known = docs.data?.docs ?? [];
  const tokensOf = new Map(known.map((d) => [d.path, d.tokens]));
  const estimate = estimateInjection(paths, inherited, known);
  const notes = estimateNotes(estimate);

  return (
    <div style={s.wrap}>
      <ProjectDocsPicker
        title={t("agent.title")}
        hint={t("agent.hint")}
        attached={paths}
        onChange={(next) => save.mutate(next)}
        notes={notes}
      />

      {inherited.length > 0 && (
        <section style={s.group} aria-label={t("agent.fromSkills")}>
          <div style={s.groupTitle}>{t("agent.fromSkills")}</div>
          <p style={s.groupHint}>{t("agent.fromSkillsHint")}</p>
          <ul style={s.list}>
            {inherited.map((doc) => (
              <li key={doc.path} style={s.inheritedRow}>
                <span className="mono" style={s.path} title={doc.path}>
                  {doc.path}
                </span>
                {notes[doc.path] && (
                  <Badge color="var(--warn)" bg="var(--warn-bg)">
                    {notes[doc.path] === "truncated" ? t("row.noteTruncated") : t("row.noteSkipped")}
                  </Badge>
                )}
                <span style={s.via}>{t("agent.viaSkills", { names: doc.skills.map((sk) => sk.name).join(", ") })}</span>
                {tokensOf.has(doc.path) && (
                  <span className="tnum" style={s.tokens}>
                    {t("row.tokens", { count: tokensOf.get(doc.path) ?? 0 })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {estimate.skipped.length > 0 && (
        <div role="status" style={s.warning}>
          {t("agent.budgetWarning", {
            limit: PROJECT_CONTEXT_LIMITS.totalTokens,
            paths: estimate.skipped.join(", "),
          })}
        </div>
      )}

      <div style={s.footer}>
        <span className="tnum" style={s.total} title={t("agent.totalLabel")}>
          {t("agent.totalTokens", { count: estimate.total })}
        </span>
        <span style={s.untrusted}>{t("agent.untrustedNote")}</span>
      </div>
    </div>
  );
}
