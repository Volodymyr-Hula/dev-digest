import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { CiRun } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { bodyRows, cellsByHeader, ciRun } from "@/test/ci-fixtures";
import { CiRunsTable } from "./CiRunsTable";

afterEach(cleanup);

function renderTable(runs: CiRun[]) {
  render(
    <IntlWrapper>
      <CiRunsTable runs={runs} />
    </IntlWrapper>,
  );
  return screen.getByRole("table", { name: "CI runs" });
}

describe("CiRunsTable", () => {
  it("AC-081/NFR-06: shows every value of each run, keeps the newest-first order of the API, and writes status and verdict as text", () => {
    const table = renderTable([
      ciRun({ id: "new", ran_at: "2026-12-23T12:00:00.000Z" }),
      ciRun({
        id: "old",
        ran_at: "2025-03-01T12:00:00.000Z",
        pr_number: 3,
        status: "failed",
        verdict: "request_changes",
        failure_reason: "unverified result",
      }),
    ]);
    const [first, second] = bodyRows(table).map((row) => cellsByHeader(table, row));

    // Every column the criterion names is present.
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Time", "Repository", "Pull request", "Commit", "Agent", "Status",
      "Verdict", "Findings", "Cost", "Duration", "Job",
    ]);
    // The newest run stays first, as the API sent it.
    expect(first!["Time"]).toHaveTextContent("2026");
    expect(second!["Time"]).toHaveTextContent("2025");
    // Repository, PR number, short SHA and agent.
    expect(first!["Repository"]).toHaveTextContent("acme/api");
    expect(first!["Pull request"]).toHaveTextContent("#7");
    expect(first!["Commit"]!.textContent).toBe("0123456");
    expect(first!["Agent"]).toHaveTextContent("Security reviewer");
    // Status and verdict are readable words, not colour alone.
    expect(first!["Status"]!.textContent).toBe("Succeeded");
    expect(first!["Verdict"]!.textContent).toBe("Approved");
    expect(second!["Status"]).toHaveTextContent("Failed");
    expect(second!["Status"]).toHaveTextContent("unverified result");
    expect(second!["Verdict"]!.textContent).toBe("Changes requested");
    // Findings are counted per severity, each named.
    expect(first!["Findings"]).toHaveTextContent("1 critical");
    expect(first!["Findings"]).toHaveTextContent("2 warning");
    expect(first!["Findings"]).toHaveTextContent("3 suggestion");
    // Cost, duration and the job link.
    expect(first!["Cost"]!.textContent).toBe("$0.250");
    expect(first!["Duration"]!.textContent).toBe("1m 15s");
    expect(within(first!["Job"]!).getByRole("link")).toHaveTextContent("View job");
  });

  it("AC-082: shows a dash for every value the run does not have, and keeps a real zero as zero", () => {
    const table = renderTable([
      ciRun({
        id: "empty",
        status: "running",
        ran_at: null,
        pr_number: null,
        repo_id: null,
        head_sha: null,
        verdict: null,
        findings_count: null,
        critical: null,
        warning: null,
        suggestion: null,
        blockers: null,
        cost_usd: null,
        duration_s: null,
        github_url: null,
      }),
      ciRun({ id: "zero", status: "no_findings", critical: 0, warning: 0, suggestion: 0, cost_usd: 0, duration_s: 0 }),
    ]);
    const [empty, zero] = bodyRows(table).map((row) => cellsByHeader(table, row));

    // Each missing value is a dash.
    for (const column of ["Time", "Pull request", "Commit", "Verdict", "Findings", "Cost", "Duration", "Job"]) {
      expect(empty![column]!.textContent, column).toBe("—");
    }
    // A run without a job has no link.
    expect(within(empty!["Job"]!).queryByRole("link")).not.toBeInTheDocument();
    // Zero is a value, not a missing one.
    expect(zero!["Status"]!.textContent).toBe("No findings");
    expect(zero!["Findings"]).toHaveTextContent("0 critical");
    expect(zero!["Findings"]).toHaveTextContent("0 suggestion");
    expect(zero!["Cost"]!.textContent).toBe("$0");
    expect(zero!["Duration"]!.textContent).toBe("0s");
  });

  it("AC-068: a run of an imported PR links to it; a run of a PR that is not imported keeps the number without a link", () => {
    const table = renderTable([
      ciRun({ id: "imported", repo_id: "repo-1", pr_number: 7 }),
      ciRun({ id: "foreign", repo_id: null, pr_number: 8 }),
    ]);
    const [imported, foreign] = bodyRows(table).map((row) => cellsByHeader(table, row));

    // The imported PR opens its studio page.
    expect(within(imported!["Pull request"]!).getByRole("link", { name: "#7" })).toHaveAttribute(
      "href",
      "/repos/repo-1/pulls/7",
    );
    // The other one still shows its number, with no link.
    expect(foreign!["Pull request"]!.textContent).toBe("#8");
    expect(within(foreign!["Pull request"]!).queryByRole("link")).not.toBeInTheDocument();
  });

  it("AC-088: a GitHub job link opens in a new tab without access to the opener", () => {
    renderTable([ciRun({ id: "r", github_url: "https://github.com/acme/api/actions/runs/1/job/2" })]);

    // The link is named after the run and points at the job.
    const link = screen.getByRole("link", { name: "View job: Security reviewer on acme/api (opens in a new tab)" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/actions/runs/1/job/2");
    expect(link).toHaveAttribute("target", "_blank");
    const rel = link.getAttribute("rel")!.split(" ");
    expect(rel).toContain("noopener");
    expect(rel).toContain("noreferrer");
  });

  it.each([
    "javascript:alert(1)",
    "http://github.com/acme/api/actions/runs/1",
    "https://github.com.evil.example/acme/api",
    "https://github.com@evil.example/acme/api",
  ])("AC-088: does not render %s as a link", (url) => {
    const table = renderTable([ciRun({ id: "r", repo_id: null, github_url: url })]);

    // No anchor at all, and the cell reads as "no job".
    expect(within(table).queryByRole("link")).not.toBeInTheDocument();
    expect(cellsByHeader(table, bodyRows(table)[0]!)["Job"]!.textContent).toBe("—");
    expect(document.querySelector(`a[href="${url}"]`)).toBeNull();
  });
});
