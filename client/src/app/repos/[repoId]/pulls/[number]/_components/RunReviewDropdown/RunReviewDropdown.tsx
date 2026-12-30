/* RunReviewDropdown — the "Run Review" popover on the PR page: tick the agents, start one
   multi-agent run (POST /pulls/:id/review { agentIds }) and open its results page.
   Not the kit Dropdown: that one closes on every click, so it can't host checkboxes. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { enabledIds, toggleId } from "@/lib/agent-selection";
import { useAgents } from "@/lib/hooks/agents";
import { useAgentRunEstimates, useStartMultiAgentRun } from "@/lib/hooks/multi-agent";
import { AgentPickerRow } from "./_components/AgentPickerRow";
import { s } from "./styles";

export function RunReviewDropdown({
  repoId,
  prId,
  size = "sm",
  kind = "primary",
  warnMerged = false,
}: {
  repoId: string;
  prId: string;
  size?: "sm" | "md" | "lg";
  kind?: "primary" | "secondary";
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
}) {
  const t = useTranslations("prReview");
  const router = useRouter();
  const agents = useAgents();
  const estimates = useAgentRunEstimates();
  const start = useStartMultiAgentRun();
  const [open, setOpen] = React.useState(false);
  // Null until the user changes a tick: the default is exactly the enabled agents.
  const [override, setOverride] = React.useState<string[] | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const all = agents.data ?? [];
  const selected = override ?? enabledIds(all);
  const ticked = all.filter((a) => selected.includes(a.id)).map((a) => a.id);

  const toggleOpen = (e: React.MouseEvent<HTMLButtonElement>) => {
    triggerRef.current = e.currentTarget;
    if (!open) setOverride(null);
    setOpen(!open);
  };

  // A rejected request leaves the popover and ticks as they are; the global toast shows why.
  const run = () =>
    start.mutate(
      { prId, agentIds: ticked },
      {
        onSuccess: (res) => {
          if (res.multi_agent_run_id) {
            router.push(`/repos/${repoId}/multi-agent/${res.multi_agent_run_id}`);
          }
        },
      },
    );

  return (
    <div ref={rootRef} style={s.root}>
      <span
        title={warnMerged ? t("runReview.mergedTooltip") : undefined}
        style={warnMerged ? s.dimmed : undefined}
      >
        <Button
          kind={kind}
          size={size}
          icon="Sparkles"
          iconRight="ChevronDown"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={toggleOpen}
        >
          {t("runReview.runReview")}
        </Button>
      </span>
      {open && (
        <div role="dialog" aria-label={t("runReview.pickTitle")} style={s.popover}>
          {warnMerged && (
            <div style={s.warning}>
              <Icon.AlertTriangle size={14} style={s.warningIcon} />
              <span>{t("runReview.mergedWarning")}</span>
            </div>
          )}
          <div style={s.head}>
            <span style={s.title}>{t("runReview.pickTitle")}</span>
            <button type="button" style={s.clear} onClick={() => setOverride([])}>
              {t("runReview.clear")}
            </button>
          </div>

          {agents.isLoading && (
            <div role="status" style={s.note}>
              {t("runReview.loadingAgents")}
            </div>
          )}
          {agents.isError && !agents.data && (
            <div role="alert" style={s.note}>
              <span>{t("runReview.loadError")}</span>
              <Button kind="secondary" size="sm" icon="RefreshCw" onClick={() => agents.refetch()}>
                {t("runReview.retry")}
              </Button>
            </div>
          )}
          {agents.data && all.length === 0 && (
            <div style={s.note}>
              <Link href="/agents" style={s.link}>
                {t("runReview.createAgent")}
              </Link>
            </div>
          )}
          {all.length > 0 && (
            <>
              <ul aria-label={t("runReview.agentListLabel")} style={s.list}>
                {all.map((a) => (
                  <AgentPickerRow
                    key={a.id}
                    agent={a}
                    checked={ticked.includes(a.id)}
                    durationMs={estimates.data?.find((e) => e.agent_id === a.id)?.avg_duration_ms ?? null}
                    onToggle={() => setOverride(toggleId(ticked, a.id))}
                  />
                ))}
              </ul>
              <div style={s.runRow}>
                <Button
                  kind="primary"
                  size="sm"
                  icon="Users"
                  full
                  loading={start.isPending}
                  disabled={ticked.length === 0}
                  onClick={run}
                >
                  {start.isPending
                    ? t("runReview.running")
                    : t("runReview.runMulti", { count: ticked.length })}
                </Button>
              </div>
            </>
          )}

          <div style={s.divider} />
          <button type="button" style={s.configure} onClick={() => router.push("/agents")}>
            <Icon.Settings size={14} />
            {t("runReview.configureAgents")}
          </button>
        </div>
      )}
    </div>
  );
}
