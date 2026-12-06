import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, AgentContext, InheritedDoc } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import {
  apiError,
  deferred,
  installFetch,
  jsonResponse,
  makeDoc,
  makeDocList,
  type FetchCall,
} from "@/test/project-context";
import { ContextTab } from "./ContextTab";

vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1", reposLoaded: true }) }));

const msg = testMessages.projectContext;

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 3,
  skill_count: 2,
};

const DOCS = [
  makeDoc("docs/api.md", 300),
  makeDoc("specs/auth.md", 450, "specs"),
  makeDoc("insights/db.md", 20, "insights"),
  makeDoc("docs/big1.md", 8000),
  makeDoc("docs/big2.md", 8000),
  makeDoc("docs/big3.md", 8000),
  makeDoc("docs/small.md", 1000),
  makeDoc("docs/huge.md", 9000),
];

const inh = (path: string, ...names: string[]): InheritedDoc => ({
  path,
  skills: names.map((name) => ({ id: `sk-${name}`, name })),
});

/** The server side of C-01 / C-03 for one agent: PUT replaces the list and echoes the contract shape. */
function setup(initial: AgentContext, opts: { putFails?: boolean } = {}) {
  let server = initial;
  const putGate = { current: null as null | ReturnType<typeof deferred<Response>> };
  const calls = installFetch({
    "GET /repos/r1/project-docs": () => jsonResponse(makeDocList(DOCS)),
    "GET /agents/ag1/context": () => jsonResponse(server),
    "PUT /agents/ag1/context": async ({ body }: FetchCall) => {
      if (putGate.current) return putGate.current.promise;
      if (opts.putFails) return apiError(500);
      server = { ...server, paths: body.paths };
      return jsonResponse(server);
    },
  });
  return { calls, putGate, puts: () => calls.filter((c) => c.method === "PUT") };
}

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <ContextTab agent={AGENT} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

const checkbox = (path: string) => screen.getByRole("checkbox", { name: `Attach ${path}` });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("agent ContextTab — autosave", () => {
  it("toggling a checkbox saves the agent's complete ordered path list, with no Save button (AC-023)", async () => {
    const user = userEvent.setup();
    const { puts } = setup({ paths: ["docs/api.md"], inherited: [] });
    renderTab();
    await screen.findByText("1 of 8 attached");
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();

    await user.click(checkbox("specs/auth.md"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]!.path).toBe("/agents/ag1/context");
    expect(puts()[0]!.body).toEqual({ paths: ["docs/api.md", "specs/auth.md"] });
    await waitFor(() => expect(checkbox("specs/auth.md")).toHaveAttribute("aria-checked", "true"));

    // Reordering sends the same complete list, in the new order.
    await user.click(screen.getByRole("button", { name: "Move up specs/auth.md" }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.body).toEqual({ paths: ["specs/auth.md", "docs/api.md"] });

    // Detaching sends what is left.
    await user.click(checkbox("docs/api.md"));
    await waitFor(() => expect(puts()).toHaveLength(3));
    expect(puts()[2]!.body).toEqual({ paths: ["specs/auth.md"] });
  });

  it("a failed save restores the checkbox and the order that preceded the change (AC-025)", async () => {
    const user = userEvent.setup();
    const { puts, putGate } = setup({ paths: ["docs/api.md", "specs/auth.md"], inherited: [] });
    renderTab();
    await screen.findByText("2 of 8 attached");

    // Attach: shown at once (optimistic), rolled back when the request fails.
    putGate.current = deferred<Response>();
    await user.click(checkbox("insights/db.md"));
    await waitFor(() => expect(checkbox("insights/db.md")).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByText("3 of 8 attached")).toBeInTheDocument();
    putGate.current.resolve(apiError(500));
    await waitFor(() => expect(checkbox("insights/db.md")).toHaveAttribute("aria-checked", "false"));
    expect(screen.getByText("2 of 8 attached")).toBeInTheDocument();

    // Reorder: order shown at once, original order restored on failure.
    putGate.current = deferred<Response>();
    await user.click(screen.getByRole("button", { name: "Move down docs/api.md" }));
    const order = () => screen.getAllByRole("button", { name: /^Move up / }).map((b) => b.getAttribute("aria-label"));
    await waitFor(() => expect(order()[0]).toBe("Move up specs/auth.md"));
    putGate.current.resolve(apiError(500));
    await waitFor(() => expect(order()[0]).toBe("Move up docs/api.md"));
    expect(order()).toEqual(["Move up docs/api.md", "Move up specs/auth.md"]);

    expect(puts().map((c) => c.body)).toEqual([
      { paths: ["docs/api.md", "specs/auth.md", "insights/db.md"] },
      { paths: ["specs/auth.md", "docs/api.md"] },
    ]);
  });
});

describe("agent ContextTab — injection estimate", () => {
  it("shows the ≈ total the next run injects: own + inherited, deduplicated, per-doc cap applied (AC-029)", async () => {
    // docs/api.md is attached AND inherited; docs/huge.md (9000) counts as 8000 once truncated.
    setup({
      paths: ["docs/api.md", "docs/huge.md"],
      inherited: [inh("docs/api.md", "api-style"), inh("specs/auth.md", "api-style")],
    });
    renderTab();

    // 300 + 8000 + 450
    expect(await screen.findByText("≈ 8,750 tokens")).toBeInTheDocument();
    expect(screen.queryByText(/would be skipped/)).toBeNull();
    // The cut doc says so in its row.
    expect(within(screen.getByTitle("docs/huge.md").closest("li")!).getByText("truncated")).toBeInTheDocument();
  });

  it("over the 20,000 budget: warns naming the skipped doc, later smaller docs still count (AC-030, EC-05)", async () => {
    setup({
      paths: ["docs/big1.md", "docs/big2.md"],
      inherited: [inh("docs/big3.md", "huge-skill"), inh("docs/small.md", "huge-skill")],
    });
    renderTab();

    const warning = await screen.findByText(/would be skipped/);
    expect(warning).toHaveAttribute("role", "status");
    expect(warning).toHaveTextContent("20,000-token budget");
    expect(warning).toHaveTextContent("docs/big3.md");
    expect(warning).not.toHaveTextContent("docs/small.md");
    expect(warning).not.toHaveTextContent("docs/big1.md");
    // 8000 + 8000 + 1000 (big3 skipped)
    expect(screen.getByText("≈ 17,000 tokens")).toBeInTheDocument();
    // The skipped inherited row is flagged too.
    const group = screen.getByRole("region", { name: msg.agent.fromSkills });
    expect(within(within(group).getAllByRole("listitem")[0]!).getByText("skipped (over budget)")).toBeInTheDocument();
  });
});

describe("agent ContextTab — From skills group", () => {
  it("lists each inherited doc read-only with the name of every skill that contributes it (AC-032)", async () => {
    setup({
      paths: ["docs/api.md"],
      inherited: [inh("specs/auth.md", "security-rules", "api-style"), inh("insights/db.md", "db-rules")],
    });
    renderTab();

    const group = await screen.findByRole("region", { name: msg.agent.fromSkills });
    expect(within(group).getByText("specs/auth.md")).toBeInTheDocument();
    expect(within(group).getByText("via security-rules, api-style")).toBeInTheDocument();
    expect(within(group).getByText("insights/db.md")).toBeInTheDocument();
    expect(within(group).getByText("via db-rules")).toBeInTheDocument();
    expect(within(group).getByText("≈ 450 tokens")).toBeInTheDocument();
    // Read-only: nothing to toggle or reorder inside the group.
    expect(within(group).queryByRole("checkbox")).toBeNull();
    expect(within(group).queryByRole("button")).toBeNull();
  });

  it("shows no group when no linked skill contributes a doc", async () => {
    setup({ paths: ["docs/api.md"], inherited: [] });
    renderTab();
    await screen.findByText("1 of 8 attached");
    expect(screen.queryByRole("region", { name: msg.agent.fromSkills })).toBeNull();
    expect(screen.getByTitle(msg.agent.totalLabel)).toHaveTextContent("≈ 300 tokens");
  });
});

describe("agent ContextTab — load states", () => {
  it("shows an inline error with Retry when the agent's context cannot be loaded (AC-037 analogue)", async () => {
    const user = userEvent.setup();
    let requests = 0;
    installFetch({
      "GET /repos/r1/project-docs": () => jsonResponse(makeDocList(DOCS)),
      "GET /agents/ag1/context": () => {
        requests += 1;
        return requests === 1 ? apiError(500) : jsonResponse({ paths: ["docs/api.md"], inherited: [] });
      },
    });
    renderTab();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(msg.agent.loadErrorTitle);
    await user.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("1 of 8 attached")).toBeInTheDocument();
  });
});
