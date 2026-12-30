"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SelectInput } from "@devdigest/ui";
import { useAgents } from "@/lib/hooks/agents";
import { useRepos } from "@/lib/hooks/core";
import { PERIODS, STATUSES, type FilterValues } from "@/app/ci-runs/_components/CiRunsView/constants";
import { s } from "./styles";

function Filter({
  name,
  value,
  options,
  onChange,
}: {
  name: "period" | "agent" | "repo" | "status";
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const t = useTranslations("ci");
  const id = `ci-runs-filter-${name}`;
  return (
    <div style={s.field}>
      <label htmlFor={id} style={s.label}>
        {t(`runs.filters.${name}`)}
      </label>
      <SelectInput id={id} value={value} onChange={onChange} options={options} mono={false} />
    </div>
  );
}

export function RunFilters({ value, onChange }: { value: FilterValues; onChange: (next: FilterValues) => void }) {
  const t = useTranslations("ci");
  const { data: agents = [] } = useAgents();
  const { data: repos = [] } = useRepos();
  const set = (patch: Partial<FilterValues>) => onChange({ ...value, ...patch });

  return (
    <div style={s.bar}>
      <Filter
        name="period"
        value={value.period}
        onChange={(v) => set({ period: v as FilterValues["period"] })}
        options={PERIODS.map((p) => ({ value: p, label: t(`runs.filters.${p}`) }))}
      />
      <Filter
        name="agent"
        value={value.agentId}
        onChange={(agentId) => set({ agentId })}
        options={[
          { value: "", label: t("runs.filters.allAgents") },
          ...agents.map((a) => ({ value: a.id, label: a.name })),
        ]}
      />
      <Filter
        name="repo"
        value={value.repo}
        onChange={(repo) => set({ repo })}
        options={[
          { value: "", label: t("runs.filters.allRepos") },
          ...repos.map((r) => ({ value: r.full_name, label: r.full_name })),
        ]}
      />
      <Filter
        name="status"
        value={value.status}
        onChange={(v) => set({ status: v as FilterValues["status"] })}
        options={[
          { value: "", label: t("runs.filters.allStatuses") },
          ...STATUSES.map((status) => ({ value: status, label: t(`status.${status}`) })),
        ]}
      />
    </div>
  );
}
