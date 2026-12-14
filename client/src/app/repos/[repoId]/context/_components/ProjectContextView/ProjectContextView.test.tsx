import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlWrapper, testMessages } from "@/test/intl";
import { apiError, installFetch, jsonResponse, makeDoc, makeDocList, type Handler } from "@/test/project-context";
import { ProjectContextView } from "./ProjectContextView";

const nav = vi.hoisted(() => ({ search: "", notFound: false }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "r1" }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [{ id: "r1", full_name: "acme/api" }] }),
  useRepoNotFound: () => nav.notFound,
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/repo-not-found", () => ({ RepoNotFound: () => <p>repo not found</p> }));

const msg = testMessages.projectContext;
const DOCS = [makeDoc("docs/arch.md", 1200), makeDoc("server/specs/auth.md", 450, "specs")];
const USAGE = [
  { path: "docs/arch.md", agents: [{ id: "a1", name: "Security" }, { id: "a2", name: "General" }], skills: [{ id: "s1", name: "zod" }] },
];

function renderView(over: Record<string, Handler> = {}) {
  installFetch({
    "GET /repos/r1/project-docs": () => jsonResponse(makeDocList(DOCS)),
    "GET /repos/r1/project-docs/content": (c) =>
      jsonResponse({ ...makeDoc(c.query.get("path")!), content: `# Body of ${c.query.get("path")}` }),
    "GET /project-docs/usage": () => jsonResponse(USAGE),
    ...over,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <ProjectContextView />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  nav.search = "";
  nav.notFound = false;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ProjectContextView", () => {
  it("lists the docs as links and opens the first one with the agents and skills that use it", async () => {
    renderView();

    // Without ?doc= the first doc is rendered as Markdown.
    expect(await screen.findByRole("heading", { name: "Body of docs/arch.md" })).toBeInTheDocument();
    const list = screen.getByRole("navigation", { name: msg.picker.listLabel });
    // Each doc links to itself; the open one is marked as current.
    expect(within(list).getByRole("link", { name: /auth\.md/ })).toHaveAttribute(
      "href",
      "/repos/r1/context?doc=server%2Fspecs%2Fauth.md",
    );
    expect(within(list).getByRole("link", { name: /arch\.md/ })).toHaveAttribute("aria-current", "true");
    // Users link to the Context tab where the attachment is edited.
    expect(await screen.findByText("2 agents:")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Security" })).toHaveAttribute("href", "/agents/a1?tab=context");
    expect(screen.getByRole("link", { name: "zod" })).toHaveAttribute("href", "/skills/s1?tab=context");
  });

  it("opens the doc named in ?doc= and says when nothing uses it", async () => {
    nav.search = "doc=server%2Fspecs%2Fauth.md";
    renderView();

    expect(await screen.findByRole("heading", { name: "Body of server/specs/auth.md" })).toBeInTheDocument();
    // This doc has no usage row.
    expect(await screen.findByText(msg.page.unused)).toBeInTheDocument();
  });

  it("filters the list by path and keeps the open doc", async () => {
    renderView();
    await screen.findByRole("heading", { name: "Body of docs/arch.md" });

    await userEvent.type(screen.getByLabelText(msg.picker.filterPlaceholder), "AUTH");

    const list = screen.getByRole("navigation", { name: msg.picker.listLabel });
    // Only the match stays listed; the document on the right does not change.
    expect(within(list).getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Body of docs/arch.md" })).toBeInTheDocument();
  });

  it("does not claim a doc is unused when the usage request fails", async () => {
    renderView({ "GET /project-docs/usage": () => apiError() });

    // The document still renders; the header states the failure.
    expect(await screen.findByText(msg.page.usageError)).toBeInTheDocument();
    expect(screen.queryByText(msg.page.unused)).toBeNull();
    expect(await screen.findByRole("heading", { name: "Body of docs/arch.md" })).toBeInTheDocument();
  });

  it("explains a repository without a clone and one without docs", async () => {
    renderView({ "GET /repos/r1/project-docs": () => jsonResponse(makeDocList([], { reason: "not_cloned" })) });
    // No clone: nothing can be listed yet.
    expect(await screen.findByText(msg.picker.notCloned.title)).toBeInTheDocument();
    cleanup();

    renderView({ "GET /repos/r1/project-docs": () => jsonResponse(makeDocList([])) });
    // Cloned, but no file matches the globs.
    expect(await screen.findByText(msg.picker.noDocs.title)).toBeInTheDocument();
  });

  it("offers a retry when the list fails to load", async () => {
    let fail = true;
    renderView({ "GET /repos/r1/project-docs": () => (fail ? apiError() : jsonResponse(makeDocList(DOCS))) });
    const retry = await screen.findByRole("button", { name: testMessages.common.actions.retry });

    fail = false;
    await userEvent.click(retry);

    // The retried request succeeds and the page opens the first doc.
    expect(await screen.findByRole("heading", { name: "Body of docs/arch.md" })).toBeInTheDocument();
  });

  it("shows the repo-not-found state for an unknown repo id", () => {
    nav.notFound = true;
    renderView();
    // A stale repo id in the URL gets the shared empty state.
    expect(screen.getByText("repo not found")).toBeInTheDocument();
  });
});
