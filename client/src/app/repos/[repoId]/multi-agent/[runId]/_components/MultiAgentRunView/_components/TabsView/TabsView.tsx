/* TabsView — one tab per agent run and the selected agent's panel. Own tablist: roving tabindex,
   arrow keys, Home and End select and focus a tab. An unknown ?agent= shows the first run. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentColumn } from "@devdigest/shared";
import { AgentPanel } from "./_components/AgentPanel";
import { s } from "./styles";

const PANEL_ID = "multi-agent-panel";
const tabId = (runId: string) => `multi-agent-tab-${runId}`;

/** Index of the tab a key moves to from `index`; null for any other key. */
function targetIndex(key: string, index: number, count: number): number | null {
  if (key === "ArrowRight") return (index + 1) % count;
  if (key === "ArrowLeft") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function TabsView({
  columns,
  agentParam,
  findingId,
  focusSeq,
  prId,
  repoFullName,
  headSha,
  onSelect,
  onOpenTrace,
}: {
  columns: AgentColumn[];
  /** The ?agent= run id, if any. */
  agentParam: string | null;
  findingId: string | null;
  focusSeq: number;
  prId: string;
  repoFullName: string | null;
  headSha: string;
  onSelect: (runId: string) => void;
  onOpenTrace: (runId: string) => void;
}) {
  const t = useTranslations("runs");
  const tabs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const active = columns.find((c) => c.run_id === agentParam) ?? columns[0];
  if (!active) return null;

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const next = targetIndex(e.key, index, columns.length);
    const column = next == null ? undefined : columns[next];
    if (next == null || !column) return;
    e.preventDefault();
    tabs.current[next]?.focus();
    onSelect(column.run_id);
  };

  return (
    <div style={s.root}>
      <div role="tablist" aria-label={t("tabs.ariaLabel")} style={s.list}>
        {columns.map((c, index) => {
          const selected = c.run_id === active.run_id;
          return (
            <button
              key={c.run_id}
              ref={(el) => {
                tabs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={tabId(c.run_id)}
              aria-selected={selected}
              aria-controls={selected ? PANEL_ID : undefined}
              tabIndex={selected ? 0 : -1}
              style={s.tab(selected)}
              onClick={() => onSelect(c.run_id)}
              onKeyDown={(e) => onKeyDown(e, index)}
            >
              <span style={s.name} title={c.agent_name}>
                {c.agent_name}
              </span>
              <span className="tnum" style={s.badge}>
                {c.score ?? t(`results.status.${c.status}`)}
              </span>
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={PANEL_ID}
        aria-labelledby={tabId(active.run_id)}
        tabIndex={0}
        style={s.panel}
      >
        <AgentPanel
          column={active}
          findingId={findingId}
          focusSeq={focusSeq}
          prId={prId}
          repoFullName={repoFullName}
          headSha={headSha}
          onOpenTrace={() => onOpenTrace(active.run_id)}
        />
      </div>
    </div>
  );
}
