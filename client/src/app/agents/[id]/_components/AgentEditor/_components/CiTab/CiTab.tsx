/* CiTab — where the agent runs in CI: installations, their runs, the gate setting and the
   export / update dialogs. GitHub is synced while the tab is mounted. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { CiSyncBanner } from "@/components/ci-sync-banner";
import { useCiInstallations, useCiSync } from "@/lib/hooks/ci";
import { ExportWizard } from "./_components/ExportWizard";
import { FailOnSetting } from "./_components/FailOnSetting";
import { InstallationRow } from "./_components/InstallationRow";
import { UpdateCiDialog } from "./_components/UpdateCiDialog";
import { s } from "./styles";

export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.ciTab");
  const installations = useCiInstallations(agent.id);
  const sync = useCiSync();
  const [dialog, setDialog] = React.useState<"export" | "update" | null>(null);

  const list = installations.data;
  const active = (list ?? []).filter((i) => i.state === "active").length;
  const close = () => setDialog(null);

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("heading")}</h2>
        {list && (
          <Badge color="var(--ok)" dot>
            {t("activeIn", { count: active })}
          </Badge>
        )}
        {!!list?.length && (
          <div style={s.actions}>
            <Button kind="secondary" icon="RefreshCw" onClick={() => setDialog("update")}>
              {t("updateConfig")}
            </Button>
            <Button kind="primary" icon="Plus" onClick={() => setDialog("export")}>
              {t("addToCi")}
            </Button>
          </div>
        )}
      </div>

      <CiSyncBanner requestFailed={sync.isError} failed={sync.data?.failed ?? []} />

      {installations.isLoading && <Skeleton height={120} />}
      {installations.isError && !list && (
        <ErrorState title={t("loadErrorTitle")} retryLabel={t("retry")} onRetry={() => installations.refetch()} />
      )}
      {list?.length === 0 && (
        <EmptyState
          icon="Workflow"
          title={t("emptyTitle")}
          body={t("emptyBody")}
          cta={t("addToCi")}
          onCta={() => setDialog("export")}
        />
      )}
      {!!list?.length && (
        <>
          <ul style={s.list}>
            {list.map((installation) => (
              <InstallationRow key={installation.id} installation={installation} />
            ))}
          </ul>
          <Button kind="ghost" icon="Plus" full style={s.addRepo} onClick={() => setDialog("export")}>
            {t("addRepository")}
          </Button>
        </>
      )}

      <FailOnSetting agent={agent} onSaved={() => void installations.refetch()} />

      {dialog === "export" && <ExportWizard agent={agent} installations={list ?? []} onClose={close} />}
      {dialog === "update" && <UpdateCiDialog agent={agent} installations={list ?? []} onClose={close} />}
    </div>
  );
}
