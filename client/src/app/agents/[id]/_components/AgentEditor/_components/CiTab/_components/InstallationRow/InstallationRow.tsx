"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Badge, Icon, Skeleton } from "@devdigest/ui";
import type { CiInstallation } from "@devdigest/shared";
import { CiRunsTable } from "@/components/ci-runs-table";
import { useCiRuns } from "@/lib/hooks/ci";
import { isGithubUrl } from "@/lib/github-urls";
import { STATUS_COLORS } from "./constants";
import { s } from "./styles";

export function InstallationRow({ installation }: { installation: CiInstallation }) {
  const t = useTranslations("ci");
  const format = useFormatter();
  const [open, setOpen] = React.useState(false);
  const { repo, state, outdated, last_run: lastRun } = installation;
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;

  return (
    <li style={s.row}>
      <div style={s.head}>
        <button
          type="button"
          style={s.toggle}
          aria-expanded={open}
          aria-label={t(open ? "ciTab.collapse" : "ciTab.expand", { repo })}
          onClick={() => setOpen((v) => !v)}
        >
          <Chevron size={14} aria-hidden="true" />
          <Icon.GitBranch size={15} aria-hidden="true" />
          <span className="mono" style={s.repo}>
            {repo}
          </span>
        </button>
        <Badge icon="Workflow">{t(`ciTab.target.${installation.target_type}`)}</Badge>
        <Badge color={state === "active" ? "var(--ok)" : "var(--text-muted)"}>{t(`ciTab.state.${state}`)}</Badge>
        {outdated && (
          <span title={t("ciTab.outdatedHint")}>
            <Badge icon="AlertTriangle" color="var(--text-primary)">
              {t("ciTab.outdated")}
            </Badge>
          </span>
        )}
        {lastRun ? (
          <>
            <Badge color={STATUS_COLORS[lastRun.status]} dot>
              {t(`status.${lastRun.status}`)}
            </Badge>
            {lastRun.ran_at && (
              <span style={s.muted}>{format.relativeTime(new Date(lastRun.ran_at), new Date())}</span>
            )}
          </>
        ) : (
          <span style={s.muted}>{t("ciTab.neverRan")}</span>
        )}
      </div>
      <div style={s.meta}>
        <span>{t("ciTab.exportedVersion", { version: installation.agent_version })}</span>
        <span>{t("ciTab.workflowVersion", { version: installation.workflow_version })}</span>
        {state === "pending" && <span>{t("ciTab.pendingHint")}</span>}
        {isGithubUrl(installation.pr_url) && (
          <a href={installation.pr_url} target="_blank" rel="noopener noreferrer" style={s.link}>
            {t("ciTab.setupPr")}
          </a>
        )}
      </div>
      {open && <InstallationRuns installationId={installation.id} />}
    </li>
  );
}

/** Mounted only while expanded, so runs are loaded on demand. */
function InstallationRuns({ installationId }: { installationId: string }) {
  const t = useTranslations("ci.ciTab");
  const runs = useCiRuns({ installation_id: installationId });

  return (
    <div style={s.runs}>
      {runs.isLoading && <Skeleton height={60} />}
      {runs.isError && !runs.data && (
        <p role="alert" style={s.muted}>
          {t("runsError")}
        </p>
      )}
      {runs.data?.length === 0 && <p style={s.muted}>{t("neverRan")}</p>}
      {!!runs.data?.length && <CiRunsTable runs={runs.data} showAgent={false} showRepo={false} />}
    </div>
  );
}
