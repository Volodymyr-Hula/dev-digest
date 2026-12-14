import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlWrapper } from "@/test/intl";
import { evalComparison, evalRunRecord } from "@/test/evals";
import { apiError, installFetch, jsonResponse, type FetchCall } from "@/test/project-context";
import { CompareModal } from "./CompareModal";

/** Compare dialog of two eval runs. Only `fetch` is faked; the real hook and components run. */

function renderModal(props: { baseId?: string; targetId?: string; onClose?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onClose = props.onClose ?? vi.fn();
  render(
    <QueryClientProvider client={client}>
      <IntlWrapper>
        <CompareModal baseId={props.baseId ?? "run-1"} targetId={props.targetId ?? "run-2"} onClose={onClose} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  return { onClose };
}

function serve(body: unknown): FetchCall[] {
  return installFetch({ "GET /eval-runs/compare": () => jsonResponse(body) });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CompareModal", () => {
  it("AC-101/AC-106/AC-107/AC-110/AC-111: shows the server's base and target, their details, the prompt diff, regressed/fixed cases and a neutral cost delta", async () => {
    // The caller passes the ids in the "wrong" order (newer first); the server answers with the older run as base.
    const calls = serve(
      evalComparison({
        base: evalRunRecord({ id: "run-1", agent_version: 2, model: "model-older", dataset_version: 4, trials: 1, cost_usd: 0.02 }),
        target: evalRunRecord({ id: "run-2", agent_version: 3, model: "model-newer", dataset_version: 4, trials: 3, cost_usd: 0.05 }),
        base_prompt: "Intro\nBe terse\nOutro",
        target_prompt: "Intro\nBe thorough\nOutro",
        cost_delta_usd: 0.03,
        regressed: [{ case_id: "c1", name: "sql-injection" }],
        fixed: [{ case_id: "c2", name: "stripe-key-leak" }, { case_id: "c3", name: "xss-render" }],
      }),
    );
    renderModal({ baseId: "run-2", targetId: "run-1" });

    const dialog = await screen.findByRole("dialog", { name: "Compare two eval runs" });

    // The request carries the ids as given; the page never reorders them itself.
    expect(calls[0]!.query.get("base")).toBe("run-2");
    expect(calls[0]!.query.get("target")).toBe("run-1");

    // The title and the panels follow the server's base (older, v2) and target (newer, v3), not the prop order.
    expect(await within(dialog).findByText("Compare runs · v2 → v3")).toBeInTheDocument();
    const base = within(dialog).getByRole("region", { name: /^Base run/ });
    expect(within(base).getByText("model-older")).toBeInTheDocument();
    expect(within(base).getByText("v2")).toBeInTheDocument();
    // The base panel shows its own cost and trials.
    expect(within(base).getByText("$0.020")).toBeInTheDocument();
    expect(within(base).getByText("1")).toBeInTheDocument();
    const target = within(dialog).getByRole("region", { name: /^Target run/ });
    expect(within(target).getByText("model-newer")).toBeInTheDocument();
    expect(within(target).getByText("v3")).toBeInTheDocument();
    expect(within(target).getByText("v4")).toBeInTheDocument();
    expect(within(target).getByText("3")).toBeInTheDocument();
    expect(within(target).getByText("$0.050")).toBeInTheDocument();

    // The prompt diff marks the one changed line as removed (base) and added (target); common lines stay.
    const diff = within(dialog).getByRole("region", { name: "System prompt" });
    expect(within(diff).getByText("Be terse")).toBeInTheDocument();
    expect(within(diff).getByText("Be thorough")).toBeInTheDocument();
    expect(within(diff).getByText("Be terse").previousElementSibling).toHaveTextContent("-");
    expect(within(diff).getByText("Be thorough").previousElementSibling).toHaveTextContent("+");
    expect(within(diff).getByText("Intro").previousElementSibling).not.toHaveTextContent(/[+-]/);

    // Regressed and fixed cases are listed separately, each with its own count.
    const regressed = within(dialog).getByRole("region", { name: "Regressed" });
    expect(within(regressed).getByRole("heading", { name: "Regressed (1)" })).toBeInTheDocument();
    expect(within(regressed).getByText("sql-injection")).toBeInTheDocument();
    expect(within(regressed).queryByText("stripe-key-leak")).not.toBeInTheDocument();
    const fixed = within(dialog).getByRole("region", { name: "Fixed" });
    expect(within(fixed).getByRole("heading", { name: "Fixed (2)" })).toBeInTheDocument();
    expect(within(fixed).getByText("stripe-key-leak")).toBeInTheDocument();
    expect(within(fixed).getByText("xss-render")).toBeInTheDocument();

    // The cost rose by $0.030 and is shown as signed text.
    const metrics = within(dialog).getByRole("list", { name: "Metrics" });
    const costCard = within(metrics).getByText("Cost difference").closest("li")!;
    const costDelta = within(costCard).getByText("+$0.030");
    // AC-111: a cost increase is not painted as an improvement (--ok) or a regression (--crit).
    expect(costDelta.style.color).not.toBe("var(--ok)");
    expect(costDelta.style.color).not.toBe("var(--crit)");
    // The recall delta (+10 pt) is the coloured kind, so the neutral cost colour is a real difference.
    const recallCard = within(metrics).getByText("Recall").closest("li")!;
    expect(within(recallCard).getByText(/\+10 pt/).style.color).toBe("var(--ok)");
  });

  it("AC-103/EC-15: runs of different case sets get a warning with both dataset versions and the common count", async () => {
    serve(
      evalComparison({
        base: evalRunRecord({ id: "run-1", dataset_version: 3 }),
        target: evalRunRecord({ id: "run-2", dataset_version: 5 }),
        dataset_mismatch: true,
        common_cases: 6,
      }),
    );
    renderModal();

    // The warning names both versions and the number of common cases the metrics cover.
    expect(
      await screen.findByText(
        "These runs used different case sets (v3 and v5). Metrics cover the 6 cases they have in common.",
      ),
    ).toBeInTheDocument();
    // Metrics are still shown for the common cases.
    expect(screen.getByRole("list", { name: "Metrics" })).toBeInTheDocument();
  });

  it("AC-104/EC-16: with no common scored cases the warning replaces metrics and deltas", async () => {
    serve(
      evalComparison({
        base: evalRunRecord({ id: "run-1", dataset_version: 1 }),
        target: evalRunRecord({ id: "run-2", dataset_version: 2 }),
        dataset_mismatch: true,
        common_cases: 0,
        base_metrics: null,
        target_metrics: null,
        deltas_pp: null,
        cost_delta_usd: null,
      }),
    );
    renderModal();

    // The warning says there is nothing to compare.
    expect(
      await screen.findByText("These runs have no common scored cases, so there are no metrics or deltas to compare."),
    ).toBeInTheDocument();
    // The metrics block (with deltas and cost difference) is not drawn at all.
    expect(screen.queryByRole("list", { name: "Metrics" })).not.toBeInTheDocument();
    expect(screen.queryByText("Cost difference")).not.toBeInTheDocument();
    // The run details and the prompt diff are still there.
    expect(screen.getByRole("region", { name: /^Base run/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "System prompt" })).toBeInTheDocument();
  });

  it("AC-105/EC-16: a partial run shows its errored-case count on the right side", async () => {
    serve(
      evalComparison({
        base: evalRunRecord({ id: "run-1", status: "completed", cases_errored: 0 }),
        target: evalRunRecord({ id: "run-2", status: "partial", cases_errored: 2 }),
      }),
    );
    renderModal();

    // The target run is partial: its 2 errored cases are named, for the target only.
    expect(await screen.findByText(/2 cases errored in the target run/)).toBeInTheDocument();
    expect(screen.queryByText(/errored in the base run/)).not.toBeInTheDocument();
  });

  it("AC-109: 'No configuration changes' only when prompt and configuration are both identical", async () => {
    serve(evalComparison({ base_prompt: "Same prompt", target_prompt: "Same prompt", config_changes: [] }));
    renderModal();

    // Identical prompt and no model/skill change: the dialog says so explicitly.
    expect(await screen.findByText("No configuration changes")).toBeInTheDocument();
    expect(screen.getByText("The system prompts are identical.")).toBeInTheDocument();
  });

  it("AC-109: when only the prompt changed, the dialog does not claim 'No configuration changes'", async () => {
    serve(evalComparison({ base_prompt: "Old text", target_prompt: "New text", config_changes: [] }));
    renderModal();

    // The prompt diff is the change; saying the configuration is unchanged would hide it.
    expect(await screen.findByText("New text")).toBeInTheDocument();
    expect(screen.queryByText("No configuration changes")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Configuration changes" })).not.toBeInTheDocument();
  });

  it("AC-108: provider, model, strategy and skill changes are each listed", async () => {
    serve(
      evalComparison({
        config_changes: [
          { kind: "provider", from: "anthropic", to: "openrouter" },
          { kind: "model", from: "claude-sonnet-4", to: "claude-haiku-5.5" },
          { kind: "strategy", from: "single", to: "map-reduce" },
          { kind: "skill_added", name: "owasp", version: 2 },
          { kind: "skill_removed", name: "style", version: 1 },
          { kind: "skill_version", name: "perf", from: 1, to: 3 },
          { kind: "skills_reordered" },
        ],
      }),
    );
    renderModal();

    const section = await screen.findByRole("region", { name: "Configuration changes" });
    // Every kind of configuration change is spelled out; a claim of "none" is absent.
    for (const text of [
      "Provider: anthropic → openrouter",
      "Model: claude-sonnet-4 → claude-haiku-5.5",
      "Strategy: single → map-reduce",
      "Skill added: owasp v2",
      "Skill removed: style v1",
      "Skill perf: v1 → v3",
      "Skills reordered",
    ]) {
      expect(within(section).getByText(text)).toBeInTheDocument();
    }
    expect(within(section).queryByText("No configuration changes")).not.toBeInTheDocument();
  });

  it("AC-138/NFR-08: a failed load shows an inline error with Retry; Escape and Close call onClose", async () => {
    let fail = true;
    installFetch({ "GET /eval-runs/compare": () => (fail ? apiError(500) : jsonResponse(evalComparison())) });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { onClose } = renderModal();

    // The load fails: an inline error and a Retry button, no comparison body.
    expect(await screen.findByText("Could not compare these runs.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    // After Retry the comparison renders.
    expect(await screen.findByRole("region", { name: /^Base run/ })).toBeInTheDocument();
    expect(screen.queryByText("Could not compare these runs.")).not.toBeInTheDocument();

    // Escape closes the dialog.
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    // The footer Close button closes it as well.
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
