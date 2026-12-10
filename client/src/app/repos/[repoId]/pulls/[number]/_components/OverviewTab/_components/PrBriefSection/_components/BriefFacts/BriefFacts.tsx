/* BriefFacts — the two-column row of a brief: the intent snapshot above the
   children (the risk areas) on the left, the blast radius snapshot on the right.
   A missing snapshot (null) renders no block. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BlastRadius, Intent } from "@devdigest/shared";
import { s } from "./styles";

function ScopeList({ title, items }: { title: string; items: string[] }) {
  const t = useTranslations("brief");
  return (
    <div>
      <div style={s.scopeTitle}>{title}</div>
      {items.length > 0 ? (
        <ul style={s.list}>
          {items.map((x, i) => (
            <li key={`${i}:${x}`}>{x}</li>
          ))}
        </ul>
      ) : (
        <div style={s.muted}>{t("facts.none")}</div>
      )}
    </div>
  );
}

function IntentBlock({ intent }: { intent: Intent }) {
  const t = useTranslations("brief");
  return (
    <section data-testid="brief-intent" aria-label={t("block.intent")} style={s.block}>
      <div style={s.blockTitle}>{t("block.intent")}</div>
      <p style={s.quote}>{intent.intent}</p>
      <ScopeList title={t("facts.inScope")} items={intent.in_scope} />
      <ScopeList title={t("facts.outOfScope")} items={intent.out_of_scope} />
    </section>
  );
}

function BlastBlock({ blast }: { blast: BlastRadius }) {
  const t = useTranslations("brief");
  return (
    <section data-testid="brief-blast" aria-label={t("block.blast")} style={s.block}>
      <div style={s.blockTitle}>{t("block.blast")}</div>
      {blast.summary && <p style={s.quote}>{blast.summary}</p>}
      {blast.counts && (
        <div data-testid="brief-blast-counts" className="tnum" style={s.muted}>
          {t("facts.blastCounts", blast.counts)}
        </div>
      )}
    </section>
  );
}

export function BriefFacts({
  intent,
  blast,
  children,
}: {
  intent: Intent | null;
  blast: BlastRadius | null;
  /** Rendered under the intent block (the risk areas). */
  children?: React.ReactNode;
}) {
  return (
    <div style={s.grid}>
      <div style={s.column}>
        {intent && <IntentBlock intent={intent} />}
        {children}
      </div>
      {blast && (
        <div style={s.column}>
          <BlastBlock blast={blast} />
        </div>
      )}
    </div>
  );
}
