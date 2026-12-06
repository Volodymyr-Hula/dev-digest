import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Agent } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { ToastProvider } from "../../../../../lib/toast";

// Mock the data hooks so the editor renders without a network/query client.
vi.mock("../../../../../lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, data: undefined }),
  useProviderModels: () => ({ data: [{ id: "gpt-4.1", provider: "openai" }] }),
}));

// The Context tab reads project-context hooks and the active repo; stub both boundaries.
vi.mock("@/lib/hooks/project-context", () => ({
  useAgentContext: () => ({ data: { paths: ["docs/api.md"], inherited: [] }, isLoading: false, isError: false }),
  useSetAgentContext: () => ({ mutate: vi.fn() }),
  useProjectDocs: () => ({
    data: { docs: [{ path: "docs/api.md", type: "docs", tokens: 300 }], globs: ["**/docs/**/*.md"], truncated: false },
    isLoading: false,
    isError: false,
  }),
  useProjectDocContent: () => ({ data: undefined, isLoading: false, isError: false }),
}));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1", reposLoaded: true }) }));

import { AgentEditor } from "./AgentEditor";

afterEach(cleanup);

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
  skill_count: 0,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <IntlWrapper>
      <ToastProvider>{ui}</ToastProvider>
    </IntlWrapper>,
  );
}

describe("A2 Agent Editor (smoke)", () => {
  it("renders the Config tab fields", () => {
    renderWithIntl(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(screen.getByText("Config")).toBeInTheDocument();
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Save agent")).toBeInTheDocument();
  });

  it("renders the Context tab (not the Config form) for ?tab=context (AC-020)", () => {
    renderWithIntl(<AgentEditor agent={AGENT} tab="context" onTab={() => {}} />);
    expect(screen.getByRole("button", { name: "Context" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Project context" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Attach docs/api.md" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText("Save agent")).not.toBeInTheDocument();
  });

  it("switching to the Context tab goes through onTab", async () => {
    const onTab = vi.fn();
    renderWithIntl(<AgentEditor agent={AGENT} tab="config" onTab={onTab} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Context" }));
    expect(onTab).toHaveBeenCalledWith("context");
  });
});
