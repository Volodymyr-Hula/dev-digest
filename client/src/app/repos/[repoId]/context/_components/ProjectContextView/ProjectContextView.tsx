/* ProjectContextView — /repos/:repoId/context: the repo's Markdown docs on the left,
   the selected one (?doc=, else the first) rendered on the right with the agents and
   skills that use it. Read-only: attaching happens on the Context tabs. */
"use client";

import React from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { DocContent, filterRows, pickerView } from "@/components/project-docs-picker";
import { RepoNotFound } from "@/components/repo-not-found";
import { useProjectDocs, useProjectDocUsage } from "@/lib/hooks/project-context";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { DocHeader } from "./_components/DocHeader";
import { DocNav } from "./_components/DocNav";
import { s } from "./styles";

export function ProjectContextView() {
  const t = useTranslations("projectContext");
  const tCommon = useTranslations("common");
  const { repoId } = useParams<{ repoId: string }>();
  const search = useSearchParams();
  const { repos } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const docs = useProjectDocs(repoId);
  const usage = useProjectDocUsage();
  const [query, setQuery] = React.useState("");

  const repoName = repos.find((r) => r.id === repoId)?.full_name ?? t("page.repoFallback");
  const crumb = [{ label: repoName }, { label: t("page.crumb") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.state}>
          <RepoNotFound />
        </div>
      </AppShell>
    );
  }

  const list = docs.data;
  const view = pickerView({ repoId, reposLoading: false, isLoading: docs.isLoading, isError: docs.isError, list });
  const all = list?.docs ?? [];
  const selected = search.get("doc") || all[0]?.path;

  return (
    <AppShell crumb={crumb}>
      {view === "list" && selected ? (
        <div style={s.layout}>
          <DocNav
            repoId={repoId}
            docs={filterRows(all, query)}
            total={all.length}
            truncated={list?.truncated ?? false}
            usedPaths={new Set((usage.data ?? []).map((u) => u.path))}
            selected={selected}
            query={query}
            onQuery={setQuery}
          />
          {/* Keyed on the path so a newly selected doc opens scrolled to its top. */}
          <section key={selected} style={s.main} aria-label={selected}>
            <DocHeader
              path={selected}
              doc={all.find((d) => d.path === selected)}
              usage={usage.data?.find((u) => u.path === selected)}
              usageState={usage.data ? "ready" : usage.isError ? "error" : "loading"}
            />
            <div style={s.content}>
              <DocContent repoId={repoId} path={selected} />
            </div>
          </section>
        </div>
      ) : (
        <div style={s.state}>
          {view === "loading" && (
            <div role="status" aria-label={t("picker.loading")}>
              <Skeleton height={240} />
            </div>
          )}
          {view === "error" && (
            <ErrorState
              title={t("picker.loadErrorTitle")}
              body={t("picker.loadErrorBody")}
              retryLabel={tCommon("actions.retry")}
              onRetry={() => docs.refetch()}
            />
          )}
          {view === "notCloned" && (
            <EmptyState icon="GitBranch" title={t("picker.notCloned.title")} body={t("picker.notCloned.body")} />
          )}
          {view === "noDocs" && (
            <EmptyState
              icon="FileText"
              title={t("picker.noDocs.title")}
              body={t("picker.noDocs.body", { globs: (list?.globs ?? []).join(", ") })}
            />
          )}
        </div>
      )}
    </AppShell>
  );
}
