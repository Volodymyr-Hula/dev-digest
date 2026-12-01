/* BlastTree — one collapsible node per changed symbol (highest rank first). */
"use client";

import React from "react";
import type { DownstreamImpact } from "@devdigest/shared";
import { BlastNode } from "./_components/BlastNode";
import { s } from "./styles";

export function BlastTree({
  downstream,
  limit,
  repoFullName,
  headSha,
}: {
  /** Already ordered by the caller (rank desc). */
  downstream: DownstreamImpact[];
  /** `limits.max_callers_per_symbol` from the response. */
  limit: number | undefined;
  repoFullName: string | null;
  headSha: string | null | undefined;
}) {
  return (
    <ul data-testid="blast-tree" style={s.list}>
      {downstream.map((item) => (
        <BlastNode
          key={`${item.file ?? ""}|${item.symbol}`}
          item={item}
          limit={limit}
          repoFullName={repoFullName}
          headSha={headSha}
        />
      ))}
    </ul>
  );
}
