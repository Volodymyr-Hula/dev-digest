/* ContextTab — repo docs attached to this skill. Every agent linked to the
   skill inherits them. Edits autosave (no skill version is created). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { ProjectDocsPicker, serializesAs } from "@/components/project-docs-picker";
import { useSetSkillContext, useSkillContext } from "@/lib/hooks/project-context";
import { s } from "./styles";

export function ContextTab({ skill }: { skill: Skill }) {
  const t = useTranslations("projectContext");
  const tCommon = useTranslations("common");
  const ctx = useSkillContext(skill.id);
  const save = useSetSkillContext(skill.id);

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
        title={t("skill.loadErrorTitle")}
        body={t("skill.loadErrorBody")}
        retryLabel={tCommon("actions.retry")}
        onRetry={() => ctx.refetch()}
      />
    );
  }

  const { paths } = ctx.data;
  return (
    <div style={s.wrap}>
      <ProjectDocsPicker
        title={t("skill.title")}
        hint={t("skill.hint")}
        attached={paths}
        onChange={(next) => save.mutate(next)}
      />
      <section style={s.serialized} aria-label={t("skill.serializesAs")}>
        <SectionLabel>{t("skill.serializesAs")}</SectionLabel>
        <pre className="mono" style={s.pre}>
          {serializesAs(paths)}
        </pre>
      </section>
    </div>
  );
}
