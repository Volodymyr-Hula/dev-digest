import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ProjectContextEntry, RunTrace } from "@devdigest/shared";
import { testMessages } from "@/test/intl";

// Mock the trace hooks so the drawer renders without a query client / SSE.
const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, cost_usd: 0.06, findings: 2, grounding: "2/2 passed" },
  prompt_assembly: { system: "You are a reviewer.", skills: "### skill", memory: null, specs: null, user: "Review PR #482" },
  tool_calls: [{ tool: "review_file", args: "src/config.ts", meta: "single-pass", ms: 1200 }],
  raw_output: '{"verdict":"request_changes"}',
  memory_pulled: [{ pr: 471, text: "rate-limit public endpoints" }],
  specs_read: [],
  skills_used: [],
  log: [
    { t: "00.10", kind: "info", msg: "Starting review with agent Security" },
    { t: "00.90", kind: "result", msg: "Citation grounding: 2/2 passed" },
  ],
};

let trace: RunTrace = TRACE;

vi.mock("@/lib/hooks/trace", () => ({
  useRunTrace: () => ({ data: trace, isLoading: false }),
}));
vi.mock("@/lib/hooks/reviews", () => ({
  useRunEvents: () => ({ events: [], running: false }),
}));

import RunTraceDrawer from "./RunTraceDrawer";

const messages = testMessages.runs;

afterEach(cleanup);
beforeEach(() => {
  trace = TRACE;
});

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <div data-theme="dark">{ui}</div>
    </NextIntlClientProvider>,
  );
}

describe("A5 Run Trace drawer (smoke)", () => {
  it("renders the trace tabs and stats", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByText("2/2 passed")).toBeInTheDocument();
    expect(screen.getByText("Tool calls")).toBeInTheDocument();
  });

  it("shows 'none' under Skills when the run used no skills", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByRole("group", { name: "Skills" })).toHaveTextContent("none");
  });

  it("lists the skills used with links to them", () => {
    trace = { ...TRACE, skills_used: [{ skill_id: "sk1", name: "payments-api-conventions", version: 2 }] };
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    const skills = screen.getByRole("group", { name: "Skills" });
    expect(within(skills).getByRole("link", { name: "payments-api-conventions v2" })).toHaveAttribute("href", "/skills/sk1");
  });

  it("switches to the live log tab", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("log"));
    // LiveLogStream renders its filter input
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
  });
});

describe("A5 Run Trace drawer — project context (SPEC-01)", () => {
  const entry = (over: Partial<ProjectContextEntry> & Pick<ProjectContextEntry, "path" | "status">): ProjectContextEntry => ({
    sources: [{ kind: "agent" }],
    tokens: 0,
    ...over,
  });
  const specsRow = () => screen.getByText("Specs read").parentElement as HTMLElement;
  const openDrawer = () =>
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);

  it("lists each injected path with its ≈ tokens, then the docs that were not injected with their status as text (AC-083, AC-084)", () => {
    trace = {
      ...TRACE,
      specs_read: ["docs/architecture.md", "specs/auth.md"],
      project_context: [
        entry({ path: "docs/architecture.md", status: "included", tokens: 1200 }),
        entry({ path: "specs/auth.md", status: "truncated", tokens: 8000 }),
        entry({ path: "docs/gone.md", status: "missing" }),
        entry({ path: "insights/binary.md", status: "unreadable", reason: "not_utf8" }),
        entry({ path: "docs/huge.md", status: "skipped_budget", tokens: 0 }),
      ],
      project_context_tokens: 9200,
    };
    openDrawer();

    const row = within(specsRow());
    // AC-083: each injected path with its ≈ token count, in prompt order.
    const arch = row.getByText("docs/architecture.md").parentElement!;
    expect(arch).toHaveTextContent("≈ 1,200 tokens");
    expect(row.getByText("specs/auth.md").parentElement!).toHaveTextContent("≈ 8,000 tokens");
    expect(row.getAllByText("specs/auth.md")).toHaveLength(1);
    expect(arch.compareDocumentPosition(row.getByText("specs/auth.md")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // AC-084: missing / unreadable / skipped are listed with their status (and reason) as text.
    expect(row.getByText("docs/gone.md").parentElement!).toHaveTextContent("missing");
    expect(row.getByText("insights/binary.md").parentElement!).toHaveTextContent("unreadable — not_utf8");
    const skipped = row.getByText("docs/huge.md").parentElement!;
    expect(skipped).toHaveTextContent("skipped (over budget)");
    // Not injected, so no token volume next to them.
    expect(row.getByText("docs/gone.md").parentElement!).not.toHaveTextContent("≈");
    expect(skipped).not.toHaveTextContent("≈");
    // The three non-injected docs come after the injected ones.
    expect(
      row.getByText("specs/auth.md").compareDocumentPosition(row.getByText("docs/gone.md")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders a doc path as plain text, never as markup or a link", () => {
    trace = {
      ...TRACE,
      specs_read: ["docs/<b>bold</b>.md"],
      project_context: [entry({ path: "docs/<b>bold</b>.md", status: "included", tokens: 5 })],
    };
    openDrawer();
    const row = within(specsRow());
    expect(row.getByText("docs/<b>bold</b>.md")).toBeInTheDocument();
    expect(row.queryByRole("link")).toBeNull();
  });

  it("names the prompt-assembly block 'Project context — attached docs (untrusted)' when it holds one (AC-085)", async () => {
    const user = userEvent.setup();
    trace = {
      ...TRACE,
      prompt_assembly: { ...TRACE.prompt_assembly, specs: "The documents below describe rules.\n<untrusted source=\"project-doc-1\">" },
      specs_read: ["docs/architecture.md"],
    };
    openDrawer();

    await user.click(screen.getByText("Prompt assembly"));
    expect(screen.getByText("Project context — attached docs (untrusted)")).toBeInTheDocument();
    await user.click(screen.getByText("Project context — attached docs (untrusted)"));
    expect(screen.getByText(/project-doc-1/)).toBeInTheDocument();
  });

  it("shows no project-context block when the prompt had none (AC-085)", async () => {
    const user = userEvent.setup();
    trace = TRACE;
    openDrawer();
    await user.click(screen.getByText("Prompt assembly"));
    expect(screen.getByText("System")).toBeInTheDocument();
    expect(screen.queryByText(/Project context/)).toBeNull();
  });

  it("renders a trace recorded before project context existed from specs_read alone (AC-086)", () => {
    // No `project_context` / `project_context_tokens` fields at all.
    trace = { ...TRACE, specs_read: ["docs/legacy.md"] };
    expect("project_context" in trace).toBe(false);
    openDrawer();

    const row = within(specsRow());
    expect(row.getByText("docs/legacy.md")).toBeInTheDocument();
    expect(specsRow()).not.toHaveTextContent("≈");
    expect(specsRow()).not.toHaveTextContent(/missing|unreadable|skipped/);
  });

  it("says 'none' when no doc was read and nothing was requested", () => {
    trace = { ...TRACE, specs_read: [] };
    openDrawer();
    expect(specsRow()).toHaveTextContent("none");
  });

  it("with nothing injected, still lists the requested docs that were missing", () => {
    trace = {
      ...TRACE,
      specs_read: [],
      project_context: [entry({ path: "docs/gone.md", status: "missing" })],
      project_context_tokens: 0,
    };
    openDrawer();
    expect(specsRow()).toHaveTextContent("docs/gone.md");
    expect(specsRow()).toHaveTextContent("missing");
    expect(specsRow()).not.toHaveTextContent("none");
  });
});


/** A parent that mounts the drawer only while it is open, like the pages do. */
function DrawerHost() {
  const [open, setOpen] = React.useState(true);
  return open ? (
    <RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => setOpen(false)} />
  ) : null;
}

const drawer = () => screen.queryByText("Agent run · Security");

describe("A5 Run Trace drawer — trace of a completed run (AC-045)", () => {
  const DROP_LINE = 'grounding dropped "SQL injection in search": line 99 is not in the diff';

  it("shows tokens in and out, cost, the grounding summary and each dropped finding's reason", async () => {
    const user = userEvent.setup();
    trace = {
      ...TRACE,
      stats: { ...TRACE.stats, grounding: "2/3 passed" },
      log: [...TRACE.log, { t: "00.95", kind: "info", msg: DROP_LINE }],
    };
    renderWithIntl(<DrawerHost />);

    expect(screen.getByText("12K→1.5K")).toBeInTheDocument();
    expect(screen.getByText("$0.060")).toBeInTheDocument();
    expect(screen.getByText("2/3 passed")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "log" }));
    expect(screen.getByText(DROP_LINE)).toBeInTheDocument();
  });
});

describe("A5 Run Trace drawer — keyboard (NFR-04)", () => {
  it("Escape closes the drawer", async () => {
    const user = userEvent.setup();
    renderWithIntl(<DrawerHost />);
    expect(drawer()).toBeInTheDocument();

    await user.keyboard("{Escape}");

    expect(drawer()).not.toBeInTheDocument();
  });

  it("with a prompt open fullscreen the first Escape closes only the prompt, the second the drawer", async () => {
    const user = userEvent.setup();
    renderWithIntl(<DrawerHost />);
    await user.click(screen.getByText("Prompt assembly"));
    await user.click(screen.getAllByRole("button", { name: "Open fullscreen" })[0]!);
    expect(screen.getAllByRole("dialog")).toHaveLength(2);

    await user.keyboard("{Escape}");

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(drawer()).toBeInTheDocument();

    await user.keyboard("{Escape}");

    expect(drawer()).not.toBeInTheDocument();
  });

  it("the live log tab and the close button work from the keyboard", async () => {
    const user = userEvent.setup();
    renderWithIntl(<DrawerHost />);

    screen.getByRole("button", { name: "log" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();

    screen.getByRole("button", { name: "Close" }).focus();
    await user.keyboard("{Enter}");
    expect(drawer()).not.toBeInTheDocument();
  });

  it("a keyboard user can reach the collapsed 'Prompt assembly' section and open it", async () => {
    const user = userEvent.setup();
    renderWithIntl(<DrawerHost />);
    expect(screen.queryByText("System")).not.toBeInTheDocument();

    let reached = false;
    for (let i = 0; i < 30 && !reached; i++) {
      await user.tab();
      reached = /^prompt assembly/i.test(document.activeElement?.textContent ?? "");
    }
    expect(reached, "Tab never focuses a 'Prompt assembly' control").toBe(true);

    await user.keyboard("{Enter}");
    expect(screen.getByText("System")).toBeInTheDocument();
  });
});
