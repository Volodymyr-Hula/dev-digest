"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { EvalRunConfig } from "@devdigest/shared";
import { s } from "./styles";

/** The agent configuration the run started with: provider, model, strategy, system prompt and skills. */
export function RunConfig({ config }: { config: EvalRunConfig }) {
  const t = useTranslations("eval.agentDashboard.runDetail");
  const facts: [string, string][] = [
    [t("provider"), config.provider],
    [t("model"), config.model],
    [t("strategy"), config.strategy],
  ];
  return (
    <section style={s.root} aria-label={t("config")}>
      <SectionLabel icon="Cpu">{t("config")}</SectionLabel>
      <dl style={s.facts}>
        {facts.map(([term, value]) => (
          <div key={term} style={s.fact}>
            <dt style={s.term}>{term}</dt>
            <dd className="mono" style={s.value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div>
        <div style={s.heading}>{t("systemPrompt")}</div>
        <pre className="mono" style={s.pre}>
          {config.system_prompt}
        </pre>
      </div>
      <div>
        <div style={s.heading}>{t("skills")}</div>
        {config.skills.length === 0 ? (
          <div style={s.muted}>{t("noSkills")}</div>
        ) : (
          <ul style={s.skills}>
            {config.skills.map((skill) => (
              <li key={skill.id}>
                <details>
                  <summary style={s.summary}>
                    <span>{t("skillVersion", { name: skill.name, version: skill.version })}</span>
                    {!skill.trusted && <span style={s.untrusted}>{t("untrusted")}</span>}
                  </summary>
                  <pre className="mono" style={{ ...s.pre, marginTop: 6 }}>
                    {skill.body}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
