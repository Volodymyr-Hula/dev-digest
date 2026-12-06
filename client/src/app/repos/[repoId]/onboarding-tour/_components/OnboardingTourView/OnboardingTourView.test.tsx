import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, act, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { OnboardingResponse } from "@devdigest/shared";
import { IntlWrapper, testMessages } from "@/test/intl";
import { generationFixture, responseFixture, tourFixture, TOUR_SHA } from "@/test/onboarding";

/**
 * Onboarding Tour page (SPEC-02). Boundaries faked: `fetch` (in-memory API, the real hooks run),
 * `next/navigation`, the app shell chrome, the repo list, toasts and Mermaid.
 */

const m = testMessages.onboarding;

vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "r1" }),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/repos/r1/onboarding-tour",
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
const repoCtx = { notFound: false };
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [{ id: "r1", full_name: "acme/payments-api" }] }),
  useRepoNotFound: () => repoCtx.notFound,
}));
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), toast: vi.fn() };
vi.mock("@/lib/toast", () => ({ useToast: () => toast }));
vi.mock("@/components/mermaid-diagram", () => ({
  MermaidDiagram: ({ chart }: { chart: string }) => <div data-testid="mermaid">{chart}</div>,
}));

import { OnboardingTourView } from "./OnboardingTourView";

// ---- in-memory API ----
type Reply = { status?: number; body: unknown } | "pending";
let getReply: () => Reply;
let postReply: () => Reply;
let calls: Array<{ method: string; path: string }>;

const reply = (r: Exclude<Reply, "pending">) => ({
  ok: (r.status ?? 200) < 400,
  status: r.status ?? 200,
  statusText: "",
  json: async () => r.body,
});

function installApi() {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init?.method ?? "GET";
      calls.push({ method, path });
      const r = method === "POST" ? postReply() : getReply();
      return r === "pending" ? new Promise(() => {}) : Promise.resolve(reply(r));
    }),
  );
}
const serve = (data: OnboardingResponse) => {
  getReply = () => ({ body: data });
};
const gets = () => calls.filter((c) => c.method === "GET").length;
const posts = () => calls.filter((c) => c.method === "POST");

// ---- jsdom gaps ----
const scrolled: string[] = [];

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <IntlWrapper>
        <OnboardingTourView />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  repoCtx.notFound = false;
  postReply = () => ({ status: 202, body: { jobId: "j1" } });
  scrolled.length = 0;
  Object.values(toast).forEach((f) => f.mockReset());
  installApi();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolled.push(this.id);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

const region = (name: string) => screen.getByRole("region", { name });

describe("OnboardingTourView: a stored tour", () => {
  it("requests the repo's tour and renders title, subtitle, TOC and the five cards in order, all expanded (AC-001–004, AC-009)", async () => {
    serve(responseFixture());
    renderView();

    expect(await screen.findByRole("heading", { level: 1, name: "Onboarding for acme/payments-api" })).toBeInTheDocument();
    expect(calls[0]).toEqual({ method: "GET", path: "/repos/r1/onboarding" });
    expect(await screen.findByText("Generated from index of 128 files · last refreshed 2 hours ago")).toBeInTheDocument();

    const titles = screen.getAllByRole("region").map((r) => r.getAttribute("aria-labelledby")).map((id) => document.getElementById(id!)!.textContent);
    expect(titles).toEqual([
      m.sections.architecture,
      m.sections["critical-paths"],
      m.sections["run-locally"],
      m.sections["reading-path"],
      m.sections["first-tasks"],
    ]);
    const toggles = screen.getAllByRole("button", { expanded: true });
    expect(toggles).toHaveLength(5);
    expect(screen.queryAllByRole("button", { expanded: false })).toHaveLength(0);

    const toc = screen.getByRole("navigation", { name: m.toc.label });
    expect(within(toc).getAllByRole("link")).toHaveLength(5);

    // content of every card is there
    expect(within(region(m.sections.architecture)).getByText("pnpm dev").tagName).toBe("CODE");
    expect(within(region(m.sections["run-locally"])).getByText("pnpm install").tagName).toBe("CODE");
    expect(screen.getByTestId("mermaid")).toHaveTextContent("flowchart TD");
    expect(within(region(m.sections["critical-paths"])).getByText("Builds the Fastify app")).toBeInTheDocument();
    expect(within(region(m.sections["reading-path"])).getByText("Product overview")).toBeInTheDocument();
    expect(within(region(m.sections["first-tasks"])).getByText("Tidy the nav")).toBeInTheDocument();
  });

  it("shows 'Nothing grounded' for an empty section and the no-setup text when no setup file was read (AC-013, AC-067)", async () => {
    serve(
      responseFixture({
        tour: tourFixture({ critical_paths: [], run_steps: [], meta: { setup_sources: [] } }),
      }),
    );
    renderView();

    const critical = await screen.findByRole("region", { name: m.sections["critical-paths"] });
    expect(within(critical).getByText(m.section.empty)).toBeInTheDocument();
    expect(within(region(m.sections["run-locally"])).getByText(m.section.noSetup)).toBeInTheDocument();
    // the cards that do hold items are untouched
    expect(within(region(m.sections["reading-path"])).queryByText(m.section.empty)).toBeNull();
  });

  it("scrolls the card named by the URL fragment into view once the tour has rendered (AC-006)", async () => {
    history.replaceState(null, "", "/repos/r1/onboarding-tour#run-locally");
    serve(responseFixture());
    renderView();

    await screen.findByRole("region", { name: m.sections["run-locally"] });
    await waitFor(() => expect(scrolled).toEqual(["run-locally"]));
  });

  it("offers Copy as Markdown and Download .md, and no Share link (AC-080)", async () => {
    serve(responseFixture());
    renderView();

    expect(await screen.findByRole("button", { name: m.actions.copyMarkdown })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.actions.downloadMarkdown })).toBeInTheDocument();
    expect(screen.queryByText(/share/i)).toBeNull();
  });

  it("Copy as Markdown writes the whole tour as Markdown to the clipboard and toasts success (AC-081)", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    serve(responseFixture());
    renderView();

    await user.click(await screen.findByRole("button", { name: m.actions.copyMarkdown }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(m.toast.copied));
    const md = writeText.mock.calls[0]![0] as string;
    expect(md.startsWith("# Onboarding for acme/payments-api")).toBe(true);
    expect(md).toContain("## First tasks");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("Copy as Markdown toasts an error when the clipboard rejects (AC-065, EC-13)", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }, configurable: true });
    serve(responseFixture());
    renderView();

    await user.click(await screen.findByRole("button", { name: m.actions.copyMarkdown }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn’t copy to clipboard"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Download .md saves the Markdown as ONBOARDING-<repo>.md with the slash replaced (AC-082)", async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    const downloads: string[] = [];
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      blobs.push(b as Blob);
      return "blob:fake";
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    serve(responseFixture());
    renderView();

    await user.click(await screen.findByRole("button", { name: m.actions.downloadMarkdown }));

    expect(downloads).toEqual(["ONBOARDING-acme-payments-api.md"]);
    expect(blobs).toHaveLength(1);
    const text = await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.readAsText(blobs[0]!);
    });
    expect(text.startsWith("# Onboarding for acme/payments-api")).toBe(true);
  });
});

describe("OnboardingTourView: loading, error, not found", () => {
  it("shows skeleton placeholders instead of the cards while loading (AC-010)", () => {
    getReply = () => "pending";
    renderView();

    expect(screen.getByRole("status", { name: m.page.loading })).toBeInTheDocument();
    expect(screen.queryAllByRole("region")).toHaveLength(0);
  });

  it("shows an error state whose Retry repeats the request and then renders the tour (AC-011)", async () => {
    const user = userEvent.setup();
    getReply = () => ({ status: 500, body: { error: { code: "internal", message: "boom" } } });
    renderView();

    expect(await screen.findByText(m.page.loadError.title)).toBeInTheDocument();
    expect(screen.queryAllByRole("region")).toHaveLength(0);
    const before = gets();

    serve(responseFixture());
    await user.click(screen.getByRole("button", { name: m.page.loadError.retry }));

    expect(await screen.findByRole("region", { name: m.sections.architecture })).toBeInTheDocument();
    expect(gets()).toBeGreaterThan(before);
    expect(screen.queryByText(m.page.loadError.title)).toBeNull();
  });

  it("shows the existing 'repo not found' state when the API answers 404 (AC-012)", async () => {
    getReply = () => ({ status: 404, body: { error: { code: "not_found", message: "Repo not found" } } });
    renderView();

    expect(await screen.findByText(testMessages.common.repoNotFound.title)).toBeInTheDocument();
    expect(screen.queryAllByRole("region")).toHaveLength(0);
    expect(screen.queryByText(m.page.loadError.title)).toBeNull();
  });

  it("shows the same 'repo not found' state when the repo list does not contain the id (AC-012)", async () => {
    repoCtx.notFound = true;
    serve(responseFixture());
    renderView();

    expect(await screen.findByText(testMessages.common.repoNotFound.title)).toBeInTheDocument();
    expect(screen.queryAllByRole("region")).toHaveLength(0);
  });
});

describe("OnboardingTourView: no tour yet", () => {
  it("names the five sections and generates on request, without export controls (AC-020, AC-083, AC-021)", async () => {
    const user = userEvent.setup();
    serve(responseFixture({ tour: null }));
    renderView();

    expect(await screen.findByText(m.empty.title)).toBeInTheDocument();
    for (const name of Object.values(m.sections)) expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: m.actions.copyMarkdown })).toBeNull();
    expect(screen.queryByRole("button", { name: m.actions.downloadMarkdown })).toBeNull();
    expect(screen.queryByRole("navigation", { name: m.toc.label })).toBeNull();

    await user.click(screen.getByRole("button", { name: m.actions.generate }));

    await waitFor(() => expect(posts()).toEqual([{ method: "POST", path: "/repos/r1/onboarding/generate" }]));
  });

  it("disables generation and points to indexing while the index holds 0 files (AC-024, EC-01)", async () => {
    const user = userEvent.setup();
    serve(responseFixture({ tour: null, index: { files_indexed: 0, last_indexed_sha: null, status: "degraded" } }));
    renderView();

    expect(await screen.findByText(m.banners.notIndexed.title, { exact: false })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: m.banners.notIndexed.link });
    expect(link).toHaveAttribute("href", "/repos/r1/pulls");
    const generate = screen.getByRole("button", { name: m.actions.generate });
    expect(generate).toBeDisabled();

    await user.click(generate);
    expect(posts()).toHaveLength(0);
  });

  it("disables Regenerate too when a tour exists but the index is empty (AC-024)", async () => {
    serve(responseFixture({ index: { files_indexed: 0, last_indexed_sha: null, status: "degraded" } }));
    renderView();

    await screen.findByText(m.banners.notIndexed.title, { exact: false });
    expect(screen.getAllByRole("button", { name: m.actions.regenerate }).every((b) => b.hasAttribute("disabled"))).toBe(true);
  });
});

describe("OnboardingTourView: generation in progress", () => {
  it("keeps the previous tour and shows a busy, disabled 'Regenerating…' control (AC-025, AC-026)", async () => {
    serve(responseFixture({ generation: generationFixture({ status: "running" }) }));
    renderView();

    const busy = await screen.findByRole("button", { name: m.actions.regenerating });
    expect(busy).toBeDisabled();
    expect(screen.getAllByRole("region")).toHaveLength(5);
    expect(screen.getByText("Builds the Fastify app")).toBeInTheDocument();
  });

  it("shows 'Generating…' disabled on the empty state while the first generation runs (AC-025)", async () => {
    serve(responseFixture({ tour: null, generation: generationFixture({ status: "queued" }) }));
    renderView();

    const busy = await screen.findByRole("button", { name: m.actions.generating });
    expect(busy).toBeDisabled();
    expect(screen.queryByRole("button", { name: m.actions.generate })).toBeNull();
  });

  it("polls every 2 s while queued/running, renders the new tour on success and stops polling (AC-025, AC-028)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const flush = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    serve(responseFixture({ generation: generationFixture({ status: "running" }) }));
    await act(async () => void renderView());
    await flush(0);

    expect(screen.getByRole("button", { name: m.actions.regenerating })).toBeDisabled();
    expect(gets()).toBe(1);

    await flush(1999);
    expect(gets()).toBe(1);
    await flush(1);
    expect(gets()).toBe(2);
    await flush(2000);
    expect(gets()).toBe(3);

    // the job finishes: the next poll brings the new tour
    serve(
      responseFixture({
        tour: tourFixture({ architecture: { summary: "A brand new summary.", diagram: null } }),
        generation: generationFixture({ status: "succeeded", finished_at: "2026-12-06T10:01:00.000Z" }),
      }),
    );
    await flush(2000);
    await flush(50); // let the fetched response reach the query cache and the DOM
    expect(gets()).toBe(4);
    expect(screen.getByText("A brand new summary.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.actions.regenerate })).toBeEnabled();
    expect(screen.queryByRole("button", { name: m.actions.regenerating })).toBeNull();

    await flush(20_000);
    expect(gets()).toBe(4);
  });

  it("re-expands collapsed cards when a newly generated tour arrives (EC-16)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const flush = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    serve(
      responseFixture({
        tour: tourFixture({ meta: { generated_at: "2026-12-06T08:00:00.000Z" } }),
        generation: generationFixture({ status: "running" }),
      }),
    );
    await act(async () => void renderView());
    await flush(0);

    const toggle = (title: string) => within(region(title)).getAllByRole("button")[0]!;
    act(() => toggle(m.sections["critical-paths"]).click());
    act(() => toggle(m.sections["first-tasks"]).click());
    expect(screen.getAllByRole("button", { expanded: false })).toHaveLength(2);

    serve(
      responseFixture({
        tour: tourFixture({ meta: { generated_at: "2026-12-06T10:01:00.000Z" } }),
        generation: generationFixture({ status: "succeeded", finished_at: "2026-12-06T10:01:00.000Z" }),
      }),
    );
    await flush(2000);
    await flush(50);

    expect(screen.queryAllByRole("button", { expanded: false })).toHaveLength(0);
    expect(screen.getAllByRole("button", { expanded: true })).toHaveLength(5);
  });
});

describe("OnboardingTourView: banners", () => {
  it("shows the failure's code text and details with a Retry that starts a new generation (AC-030)", async () => {
    const user = userEvent.setup();
    serve(
      responseFixture({
        generation: generationFixture({ status: "failed", error_code: "llm_failed", error: "401 invalid api key" }),
      }),
    );
    renderView();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(m.banners.failed.title)).toBeInTheDocument();
    expect(within(alert).getByText(m.banners.failed.codes.llm_failed)).toBeInTheDocument();
    expect(within(alert).getByText("Details: 401 invalid api key")).toBeInTheDocument();
    // the previous tour is still shown
    expect(screen.getAllByRole("region")).toHaveLength(5);

    await user.click(within(alert).getByRole("button", { name: m.banners.failed.retry }));

    await waitFor(() => expect(posts()).toEqual([{ method: "POST", path: "/repos/r1/onboarding/generate" }]));
  });

  it("shows the matching text for another failure code", async () => {
    serve(responseFixture({ tour: null, generation: generationFixture({ status: "failed", error_code: "interrupted" }) }));
    renderView();
    expect(await screen.findByRole("alert")).toHaveTextContent(m.banners.failed.codes.interrupted);
  });

  it("shows 'Generated from an older index (abcdef1)' with a Regenerate when the shas differ (AC-037, EC-03)", async () => {
    const user = userEvent.setup();
    serve(responseFixture({ index: { last_indexed_sha: "9999999aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" } }));
    renderView();

    const text = await screen.findByText("Generated from an older index (abcdef1)");
    const banner = text.closest('[role="status"]') as HTMLElement;
    await user.click(within(banner).getByRole("button", { name: m.actions.regenerate }));

    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("shows no outdated banner while the tour matches the current index", async () => {
    serve(responseFixture());
    renderView();
    await screen.findByRole("region", { name: m.sections.architecture });
    expect(screen.queryByText(/older index/)).toBeNull();
    expect(screen.queryByText(m.banners.partial)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["partial", "degraded"] as const)("shows the partial-index notice for a tour built from a %s index (AC-038, EC-02)", async (status) => {
    serve(responseFixture({ tour: tourFixture({ meta: { index_status: status, indexed_sha: TOUR_SHA } }) }));
    renderView();
    expect(await screen.findByText("Built from a partial index; some files may be missing")).toBeInTheDocument();
  });
});
