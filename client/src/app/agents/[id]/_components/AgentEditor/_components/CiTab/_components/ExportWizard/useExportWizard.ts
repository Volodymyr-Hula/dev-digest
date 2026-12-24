"use client";

import React from "react";
import type { Agent, CiInstallation, CiPostAs, CiPreview, CiTrigger } from "@devdigest/shared";
import { downloadZip } from "@/lib/download-zip";
import { useCiPreview, useExportToCi } from "@/lib/hooks/ci";
import { useRepos, useSecretsStatus } from "@/lib/hooks/core";
import { useActiveRepo } from "@/lib/repo-context";
import { DEFAULT_POST_AS, DEFAULT_TRIGGERS, WORKFLOW_MAX_CHARS } from "./constants";
import { hasOtherAgents, yamlError } from "./helpers";

/** A change of the repository or of a Configure option. */
export type WizardChange = { repo?: string; postAs?: CiPostAs; triggers?: CiTrigger[] };
export type Delivery = "open_pr" | "files";
export type WorkflowProblem = { kind: "length" } | { kind: "yaml"; message: string } | null;

export function useExportWizard(agent: Agent, installations: CiInstallation[]) {
  const repos = useRepos();
  const { repoId } = useActiveRepo();
  const secrets = useSecretsStatus();
  const exportCi = useExportToCi(agent.id);

  const [step, setStep] = React.useState(0);
  const [pickedRepo, setPickedRepo] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<Omit<WizardChange, "repo">>({});
  /** The workflow text, only while it differs from the generated one. */
  const [edited, setEdited] = React.useState<string | null>(null);
  /** A change waiting for "regenerate or keep". */
  const [pending, setPending] = React.useState<WizardChange | null>(null);
  const [seen, setSeen] = React.useState<CiPreview | null>(null);
  const [pickedDelivery, setDelivery] = React.useState<Delivery>("open_pr");

  const repo = pickedRepo ?? repos.data?.find((r) => r.id === repoId)?.full_name ?? "";
  const installation = installations.find((i) => i.repo === repo);
  const postAs = picked.postAs ?? installation?.post_as ?? DEFAULT_POST_AS;
  const triggers = picked.triggers ?? installation?.triggers ?? DEFAULT_TRIGGERS;
  const providerOk = agent.provider === "openrouter";

  const preview = useCiPreview(
    agent.id,
    { repo, post_as: postAs, triggers },
    step > 0 && providerOk && repo !== "" && triggers.length > 0,
  );
  // The last preview stays at hand while a changed option is being generated.
  if (preview.data && preview.data !== seen) setSeen(preview.data);
  const latest = preview.data ?? seen;
  const generated = preview.data?.files.find((f) => f.editable)?.contents;
  // With no event nothing can be generated: keep the last files, so Back does not end on a spinner.
  const shown = triggers.length === 0 ? (seen ?? undefined) : preview.data;

  let problem: WorkflowProblem = null;
  if (edited !== null) {
    const message = yamlError(edited);
    if (edited.length > WORKFLOW_MAX_CHARS) problem = { kind: "length" };
    else if (message) problem = { kind: "yaml", message };
  }

  const apply = ({ repo: nextRepo, ...options }: WizardChange) => {
    if (nextRepo === undefined) {
      setPicked((current) => ({ ...current, ...options }));
      return;
    }
    setPickedRepo(nextRepo);
    setPicked({});
    setSeen(null);
  };

  const noToken = secrets.data?.github === false;
  const delivery: Delivery = noToken ? "files" : pickedDelivery;

  return {
    step,
    next: () => setStep((n) => n + 1),
    back: () => {
      exportCi.reset();
      setStep((n) => n - 1);
    },
    repos,
    repo,
    postAs,
    triggers,
    providerOk,
    preview,
    shown,
    slug: latest?.slug ?? installation?.slug,
    shared: hasOtherAgents(latest?.files.find((f) => f.editable)?.contents),
    edited,
    problem,
    editWorkflow: (text: string) => {
      // Pins the repository, so an edit can never move to another one.
      setPickedRepo(repo);
      setEdited(text === generated ? null : text);
    },
    change: (next: WizardChange) => {
      if (next.repo === repo) return;
      if (edited !== null) setPending(next);
      else apply(next);
    },
    pending,
    regenerate: () => {
      if (pending) apply(pending);
      setEdited(null);
      setPending(null);
    },
    keepEdits: () => setPending(null),
    noToken,
    delivery,
    setDelivery,
    exportCi,
    install: () =>
      exportCi.mutate(
        {
          repo,
          post_as: postAs,
          triggers,
          target: "gha",
          action: delivery,
          ...(edited !== null ? { workflow: edited } : {}),
        },
        {
          onSuccess: (result) => {
            if (result.zip_base64) downloadZip(result.zip_base64, `devdigest-ci-${result.installation.slug}.zip`);
          },
        },
      ),
  };
}
