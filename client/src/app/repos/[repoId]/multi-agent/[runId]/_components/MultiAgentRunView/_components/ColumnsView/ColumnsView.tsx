/* ColumnsView — one column per agent run, side by side. */
"use client";

import React from "react";
import type { AgentColumn } from "@devdigest/shared";
import { AgentColumnCard } from "./_components/AgentColumnCard";
import { s } from "./styles";

export function ColumnsView({
  columns,
  onOpenFinding,
  onOpenTrace,
}: {
  columns: AgentColumn[];
  onOpenFinding: (runId: string, findingId: string) => void;
  onOpenTrace: (runId: string) => void;
}) {
  return (
    <div style={s.grid}>
      {columns.map((column) => (
        <AgentColumnCard
          key={column.run_id}
          column={column}
          onOpenFinding={(findingId) => onOpenFinding(column.run_id, findingId)}
          onOpenTrace={() => onOpenTrace(column.run_id)}
        />
      ))}
    </div>
  );
}
