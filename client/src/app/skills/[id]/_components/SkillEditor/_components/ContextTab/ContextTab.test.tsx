import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SkillContext } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { makeSkill } from "@/test/skills";
import { apiError, deferred, installFetch, jsonResponse, makeDoc, makeDocList } from "@/test/project-context";
import { ContextTab } from "./ContextTab";

vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1", reposLoaded: true }) }));

const msg = testMessages.projectContext;
const SKILL = makeSkill({ id: "sk1", name: "pr-quality-rubric", version: 5 });

const DOCS = [
  makeDoc("docs/api.md", 300),
  makeDoc("specs/auth.md", 450, "specs"),
  makeDoc("insights/db.md", 20, "insights"),
];

function setup(initial: SkillContext) {
  let server = initial;
  const putGate = { current: null as null | ReturnType<typeof deferred<Response>> };
  const calls = installFetch({
    "GET /repos/r1/project-docs": () => jsonResponse(makeDocList(DOCS)),
    "GET /skills/sk1/context": () => jsonResponse(server),
    "PUT /skills/sk1/context": ({ body }) => {
      if (putGate.current) return putGate.current.promise;
      server = { paths: body.paths };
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
        <ContextTab skill={SKILL} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

const checkbox = (path: string) => screen.getByRole("checkbox", { name: `Attach ${path}` });
const serialized = () => screen.getByRole("region", { name: msg.skill.serializesAs });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("skill ContextTab", () => {
  it("shows 'Project context to use' with the picker (list, filter, preview, not-found, reorder) and the inheritance note (AC-050, AC-055)", async () => {
    const user = userEvent.setup();
    setup({ paths: ["gone/old.md", "docs/api.md"] });
    renderTab();

    const section = await screen.findByRole("region", { name: "Project context to use" });
    expect(within(section).getByRole("heading", { name: "Project context to use" })).toBeInTheDocument();
    // AC-055: every agent linked to the skill inherits the documents.
    expect(within(section).getByText(/Any agent using this skill inherits these documents/)).toBeInTheDocument();
    // Same picker behaviour as the agent tab: rows, count, not-found badge, preview, reorder, filter.
    expect(await within(section).findByText("2 of 3 attached")).toBeInTheDocument();
    expect(within(section).getByRole("checkbox", { name: "Attach docs/api.md" })).toHaveAttribute("aria-checked", "true");
    expect(within(section).getByText("≈ 450 tokens")).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Preview specs/auth.md" })).toBeInTheDocument();
    expect(within(within(section).getByTitle("gone/old.md").closest("li")!).getByText("not found")).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Move down gone/old.md" })).toBeEnabled();

    await user.type(within(section).getByRole("textbox", { name: msg.picker.filterPlaceholder }), "SPECS");
    expect(within(section).queryByTitle("docs/api.md")).toBeNull();
    expect(within(section).getByTitle("specs/auth.md")).toBeInTheDocument();
  });

  it("toggling saves the skill's complete ordered list without a Save button; 'Serializes as' follows the list (AC-051, AC-054)", async () => {
    const user = userEvent.setup();
    const { puts } = setup({ paths: ["docs/api.md"] });
    renderTab();
    await screen.findByText("1 of 3 attached");

    // AC-054: heading + the attached paths in order.
    expect(serialized()).toHaveTextContent("## Project context");
    expect(serialized()).toHaveTextContent("docs/api.md");
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();

    await user.click(checkbox("specs/auth.md"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]!.path).toBe("/skills/sk1/context");
    expect(puts()[0]!.body).toEqual({ paths: ["docs/api.md", "specs/auth.md"] });
    await waitFor(() => expect(serialized()).toHaveTextContent("specs/auth.md"));
    const text = serialized().textContent!;
    expect(text.indexOf("## Project context")).toBeLessThan(text.indexOf("docs/api.md"));
    expect(text.indexOf("docs/api.md")).toBeLessThan(text.indexOf("specs/auth.md"));

    await user.click(screen.getByRole("button", { name: "Move up specs/auth.md" }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.body).toEqual({ paths: ["specs/auth.md", "docs/api.md"] });
  });

  it("serializes only the heading when nothing is attached (AC-054)", async () => {
    setup({ paths: [] });
    renderTab();
    await screen.findByText("0 of 3 attached");
    expect(within(serialized()).getByText("## Project context")).toBeInTheDocument();
  });

  it("a failed save restores the checkbox, the order and the 'Serializes as' preview (AC-053)", async () => {
    const user = userEvent.setup();
    const { puts, putGate } = setup({ paths: ["docs/api.md"] });
    renderTab();
    await screen.findByText("1 of 3 attached");

    putGate.current = deferred<Response>();
    await user.click(checkbox("insights/db.md"));
    await waitFor(() => expect(checkbox("insights/db.md")).toHaveAttribute("aria-checked", "true"));
    expect(serialized()).toHaveTextContent("insights/db.md");

    putGate.current.resolve(apiError(500));
    await waitFor(() => expect(checkbox("insights/db.md")).toHaveAttribute("aria-checked", "false"));
    expect(serialized()).not.toHaveTextContent("insights/db.md");
    expect(serialized()).toHaveTextContent("docs/api.md");
    expect(screen.getByText("1 of 3 attached")).toBeInTheDocument();
    expect(puts()).toHaveLength(1);
  });

  it("shows an inline error with Retry when the skill's context cannot be loaded", async () => {
    const user = userEvent.setup();
    let requests = 0;
    installFetch({
      "GET /repos/r1/project-docs": () => jsonResponse(makeDocList(DOCS)),
      "GET /skills/sk1/context": () => {
        requests += 1;
        return requests === 1 ? apiError(500) : jsonResponse({ paths: [] });
      },
    });
    renderTab();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(msg.skill.loadErrorTitle);
    await user.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("0 of 3 attached")).toBeInTheDocument();
  });
});
