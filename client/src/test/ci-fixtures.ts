/* Fixtures for the Export-to-CI UI tests (CI tab, update dialog, CI Runs). */
import { within } from "@testing-library/react";
import type { Agent, CiInstallation, CiRun } from "@devdigest/shared";

export function ciAgent(over: Partial<Agent> = {}): Agent {
  return {
    id: "a1",
    name: "Security reviewer",
    description: "",
    provider: "openrouter",
    model: "vendor/model",
    system_prompt: "Review.",
    enabled: true,
    version: 3,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
    skill_count: 0,
    ...over,
  };
}

export function ciInstallation(over: Partial<CiInstallation> & Pick<CiInstallation, "id" | "repo">): CiInstallation {
  return {
    agent_id: "a1",
    target_type: "gha",
    installed_at: "2026-12-20T10:00:00.000Z",
    state: "active",
    slug: "security-reviewer",
    agent_version: 3,
    workflow_version: 1,
    triggers: ["opened", "synchronize"],
    post_as: "github_review",
    pr_url: null,
    outdated: false,
    last_run: null,
    ...over,
  };
}

export function ciRun(over: Partial<CiRun> & Pick<CiRun, "id">): CiRun {
  return {
    ci_installation_id: "i1",
    repo: "acme/api",
    repo_id: "repo-1",
    pr_number: 7,
    head_sha: "0123456789abcdef0123456789abcdef01234567",
    agent_id: "a1",
    agent: "Security reviewer",
    status: "succeeded",
    verdict: "approve",
    failure_reason: null,
    findings_count: 6,
    critical: 1,
    warning: 2,
    suggestion: 3,
    blockers: 1,
    cost_usd: 0.25,
    duration_s: 75,
    ran_at: "2026-12-23T12:00:00.000Z",
    github_url: "https://github.com/acme/api/actions/runs/1/job/2",
    source: "ci",
    ...over,
  };
}

/** The cells of one row of a table, keyed by the column header text. */
export function cellsByHeader(table: HTMLElement, row: HTMLElement): Record<string, HTMLElement> {
  const headers = within(table).getAllByRole("columnheader").map((h) => h.textContent ?? "");
  const cells = within(row).getAllByRole("cell");
  return Object.fromEntries(headers.map((h, i) => [h, cells[i]!]));
}

/** The body rows of a table, in document order. */
export function bodyRows(table: HTMLElement): HTMLElement[] {
  return within(table).getAllByRole("row").slice(1);
}
