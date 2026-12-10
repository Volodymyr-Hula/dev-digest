import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlWrapper, testMessages } from "@/test/intl";
import { apiError, deferred, installFetch, jsonResponse, makeDoc, makeDocList } from "@/test/project-context";
import { ProjectDocsPicker } from "./ProjectDocsPicker";

const repo = vi.hoisted(() => ({ value: { repoId: "r1" as string | null, reposLoaded: true } }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => repo.value }));

const msg = testMessages.projectContext;
const LIST_PATH = "/repos/r1/project-docs";
const CONTENT_PATH = "/repos/r1/project-docs/content";

// 7 listed docs, as in the design ("2 of 7 attached").
const DOCS = [
  makeDoc("docs/architecture.md", 1200, "docs"),
  makeDoc("docs/api.md", 300, "docs"),
  makeDoc("specs/auth.md", 450, "specs"),
  makeDoc("specs/billing.md", 80, "specs"),
  makeDoc("insights/db.md", 20, "insights"),
  makeDoc("insights/cache.md", 10, "insights"),
  makeDoc("notes/misc.md", 5, "other"),
];

/** Controlled host: the picker saves nothing itself, so keep the list in state like a tab does. */
function Host({ initial, onChange }: { initial: string[]; onChange: (paths: string[]) => void }) {
  const [attached, setAttached] = React.useState(initial);
  return (
    <ProjectDocsPicker
      title="Project context"
      hint="hint"
      attached={attached}
      onChange={(next) => {
        onChange(next);
        setAttached(next);
      }}
    />
  );
}

function renderPicker(initial: string[] = [], onChange: (paths: string[]) => void = () => {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <Host initial={initial} onChange={onChange} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}

const rowOf = (path: string) => screen.getByTitle(path).closest("li") as HTMLElement;
const rowPaths = () =>
  within(screen.getByRole("list", { name: msg.picker.listLabel }))
    .getAllByRole("listitem")
    .map((li) => within(li).getByRole("checkbox").closest("label")!.textContent!.replace(/^Attach /, ""));

/** Minimal DataTransfer so the drag handlers can store and read the payload. */
function dataTransfer() {
  const store = new Map<string, string>();
  return {
    effectAllowed: "",
    setData: (k: string, v: string) => void store.set(k, v),
    getData: (k: string) => store.get(k) ?? "",
    setDragImage: () => {},
  };
}

beforeEach(() => {
  repo.value = { repoId: "r1", reposLoaded: true };
  installFetch({ [`GET ${LIST_PATH}`]: () => jsonResponse(makeDocList(DOCS)) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ProjectDocsPicker — list", () => {
  it("shows one row per doc: attach checkbox named by path, path, type badge, ≈ tokens, Preview; attached first; 'N of M attached'", async () => {
    renderPicker(["specs/auth.md", "docs/api.md"]);

    // AC-028
    expect(await screen.findByText("2 of 7 attached")).toBeInTheDocument();

    // AC-020 + NFR-05 + NFR-04: accessible name holds the path; badges carry text; tokens are labelled "≈".
    const row = rowOf("specs/auth.md");
    expect(within(row).getByRole("checkbox", { name: "Attach specs/auth.md" })).toHaveAttribute("aria-checked", "true");
    expect(within(row).getByText("specs/auth.md")).toBeInTheDocument();
    expect(within(row).getByText("specs")).toBeInTheDocument();
    expect(within(row).getByText("≈ 450 tokens")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Preview specs/auth.md" })).toBeInTheDocument();
    expect(within(rowOf("docs/architecture.md")).getByText("≈ 1,200 tokens")).toBeInTheDocument();
    expect(within(rowOf("notes/misc.md")).getByText("other")).toBeInTheDocument();
    expect(within(rowOf("docs/architecture.md")).getByRole("checkbox", { name: "Attach docs/architecture.md" })).toHaveAttribute(
      "aria-checked",
      "false",
    );

    // AC-021: attached docs first in attachment order, then the rest by path.
    expect(rowPaths()).toEqual([
      "specs/auth.md",
      "docs/api.md",
      "docs/architecture.md",
      "insights/cache.md",
      "insights/db.md",
      "notes/misc.md",
      "specs/billing.md",
    ]);
  });

  it("filters case-insensitively by path and keeps the attached count (AC-022)", async () => {
    const user = userEvent.setup();
    renderPicker(["docs/api.md"]);
    await screen.findByText("1 of 7 attached");

    await user.type(screen.getByRole("textbox", { name: msg.picker.filterPlaceholder }), "SPECS/");
    expect(rowPaths()).toEqual(["specs/auth.md", "specs/billing.md"]);
    expect(screen.getByText("1 of 7 attached")).toBeInTheDocument();

    await user.clear(screen.getByRole("textbox", { name: msg.picker.filterPlaceholder }));
    await user.type(screen.getByRole("textbox", { name: msg.picker.filterPlaceholder }), "zzz");
    expect(screen.queryByRole("list", { name: msg.picker.listLabel })).toBeNull();
    expect(screen.getByText("No documents match “zzz”.")).toBeInTheDocument();
  });

  it("shows the full path in a tooltip and cuts a long path in the middle (EC-13)", async () => {
    const long = "server/specs/some/very/deeply/nested/folder/structure/architecture-decisions.md";
    installFetch({ [`GET ${LIST_PATH}`]: () => jsonResponse(makeDocList([makeDoc(long, 10, "specs")])) });
    renderPicker();

    const pathEl = await screen.findByTitle(long);
    expect(pathEl.textContent).toContain("…");
    expect(pathEl.textContent!.length).toBeLessThan(long.length);
    expect(pathEl.textContent!.startsWith("server/specs/")).toBe(true);
    expect(pathEl.textContent!.endsWith("architecture-decisions.md")).toBe(true);
    // The accessible names keep the whole path.
    expect(screen.getByRole("checkbox", { name: `Attach ${long}` })).toBeInTheDocument();
  });

  it("tells the user when the listing was capped (AC-007 / EC-12)", async () => {
    installFetch({ [`GET ${LIST_PATH}`]: () => jsonResponse(makeDocList(DOCS, { truncated: true })) });
    renderPicker();
    expect(await screen.findByText(msg.picker.truncatedList)).toBeInTheDocument();
  });
});

describe("ProjectDocsPicker — attach and reorder", () => {
  it("attaching appends the doc and detaching removes it; onChange gets the whole ordered list", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderPicker(["docs/api.md"], onChange);
    await screen.findByText("1 of 7 attached");

    await user.click(screen.getByRole("checkbox", { name: "Attach specs/auth.md" }));
    expect(onChange).toHaveBeenLastCalledWith(["docs/api.md", "specs/auth.md"]);
    expect(screen.getByText("2 of 7 attached")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Attach docs/api.md" }));
    expect(onChange).toHaveBeenLastCalledWith(["specs/auth.md"]);
  });

  it("Move down / Move up shift an attached row by one and save the new order; the ends are disabled (AC-027, NFR-05)", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const [a, b, c] = ["docs/api.md", "specs/auth.md", "insights/db.md"];
    renderPicker([a!, b!, c!], onChange);
    await screen.findByText("3 of 7 attached");

    expect(screen.getByRole("button", { name: `Move up ${a}` })).toBeDisabled();
    expect(screen.getByRole("button", { name: `Move down ${c}` })).toBeDisabled();
    // Unattached rows have no reorder controls.
    expect(screen.queryByRole("button", { name: "Move up docs/architecture.md" })).toBeNull();

    await user.click(screen.getByRole("button", { name: `Move down ${a}` }));
    expect(onChange).toHaveBeenLastCalledWith([b, a, c]);
    expect(rowPaths().slice(0, 3)).toEqual([b, a, c]);

    await user.click(screen.getByRole("button", { name: `Move up ${c}` }));
    expect(onChange).toHaveBeenLastCalledWith([b, c, a]);
    expect(rowPaths().slice(0, 3)).toEqual([b, c, a]);
  });

  it("dropping a dragged handle on another attached row reorders and saves (AC-026)", async () => {
    const onChange = vi.fn();
    renderPicker(["docs/api.md", "specs/auth.md", "insights/db.md"], onChange);
    await screen.findByText("3 of 7 attached");

    const dt = dataTransfer();
    fireEvent.dragStart(screen.getByTitle("Drag to reorder insights/db.md"), { dataTransfer: dt });
    const target = rowOf("docs/api.md");
    fireEvent.dragOver(target, { dataTransfer: dt });
    fireEvent.drop(target, { dataTransfer: dt });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(["insights/db.md", "docs/api.md", "specs/auth.md"]);
    expect(rowPaths().slice(0, 3)).toEqual(["insights/db.md", "docs/api.md", "specs/auth.md"]);
  });

  it("dropping a row on itself saves nothing", async () => {
    const onChange = vi.fn();
    renderPicker(["docs/api.md", "specs/auth.md"], onChange);
    await screen.findByText("2 of 7 attached");

    const dt = dataTransfer();
    fireEvent.dragStart(screen.getByTitle("Drag to reorder docs/api.md"), { dataTransfer: dt });
    fireEvent.drop(rowOf("docs/api.md"), { dataTransfer: dt });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("marks an attached path that is not among the repo's docs 'not found'; its checkbox detaches it (AC-031)", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderPicker(["removed/old.md", "docs/api.md"], onChange);
    await screen.findByText("2 of 7 attached");

    const row = rowOf("removed/old.md");
    expect(within(row).getByText("not found")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /^Preview/ })).toBeNull();
    // The found attached row has no such badge.
    expect(within(rowOf("docs/api.md")).queryByText("not found")).toBeNull();
    // Stale attachments stay visible, at the top where they were attached.
    expect(rowPaths()[0]).toBe("removed/old.md");

    await user.click(within(row).getByRole("checkbox", { name: "Attach removed/old.md" }));
    expect(onChange).toHaveBeenLastCalledWith(["docs/api.md"]);
    expect(screen.queryByTitle("removed/old.md")).toBeNull();
  });
});

describe("ProjectDocsPicker — preview drawer", () => {
  const MD = "# Architecture rules\n\nModule `api/` never imports `db/` directly.\n\n- see [ADR](https://example.com/adr)";

  it("opens a drawer with the path, type, ≈ tokens and the document rendered as Markdown; Escape closes it (AC-033, AC-034)", async () => {
    const user = userEvent.setup();
    const calls = installFetch({
      [`GET ${LIST_PATH}`]: () => jsonResponse(makeDocList(DOCS)),
      [`GET ${CONTENT_PATH}`]: ({ query }) =>
        jsonResponse({ ...DOCS.find((d) => d.path === query.get("path"))!, content: MD }),
    });
    renderPicker();

    await user.click(await screen.findByRole("button", { name: "Preview docs/architecture.md" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("docs/architecture.md")).toBeInTheDocument();
    expect(within(dialog).getByText("docs · ≈ 1,200 tokens")).toBeInTheDocument();
    // Rendered as Markdown, not as raw text.
    expect(await within(dialog).findByRole("heading", { name: "Architecture rules" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "ADR" })).toHaveAttribute("href", "https://example.com/adr");
    expect(within(dialog).queryByText(/^# Architecture/)).toBeNull();
    // Content is fetched by the doc's repo-relative path, only once the preview opens.
    const contentCalls = calls.filter((c) => c.path === CONTENT_PATH);
    expect(contentCalls).toHaveLength(1);
    expect(contentCalls[0]!.query.get("path")).toBe("docs/architecture.md");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows a loading placeholder, then an inline error with Retry when the content request fails (AC-035)", async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    let contentRequests = 0;
    installFetch({
      [`GET ${LIST_PATH}`]: () => jsonResponse(makeDocList(DOCS)),
      [`GET ${CONTENT_PATH}`]: () => {
        contentRequests += 1;
        if (contentRequests === 1) return gate.promise;
        return jsonResponse({ ...DOCS[1]!, content: "Recovered **text**" });
      },
    });
    renderPicker();

    await user.click(await screen.findByRole("button", { name: "Preview docs/api.md" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("status", { name: msg.drawer.loading })).toBeInTheDocument();

    gate.resolve(apiError(500));
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(msg.drawer.errorTitle);

    await user.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await within(dialog).findByText("Recovered")).toBeInTheDocument();
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(contentRequests).toBe(2);
  });
});

describe("ProjectDocsPicker — list states", () => {
  it("shows a loading placeholder in place of the list while the list loads (AC-036)", async () => {
    const gate = deferred<Response>();
    installFetch({ [`GET ${LIST_PATH}`]: () => gate.promise });
    renderPicker();

    expect(await screen.findByRole("status", { name: msg.picker.loading })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: msg.picker.listLabel })).toBeNull();

    gate.resolve(jsonResponse(makeDocList(DOCS)));
    expect(await screen.findByRole("list", { name: msg.picker.listLabel })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: msg.picker.loading })).toBeNull();
  });

  it("shows an inline error with Retry when the list request fails; Retry loads the list (AC-037)", async () => {
    const user = userEvent.setup();
    let requests = 0;
    installFetch({
      [`GET ${LIST_PATH}`]: () => {
        requests += 1;
        return requests === 1 ? apiError(500) : jsonResponse(makeDocList(DOCS));
      },
    });
    renderPicker();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(msg.picker.loadErrorTitle);
    expect(screen.queryByRole("list", { name: msg.picker.listLabel })).toBeNull();

    await user.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("0 of 7 attached")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("not-cloned repo: empty state about the clone sits above the attached paths, which stay editable (AC-038, EC-09)", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    installFetch({
      [`GET ${LIST_PATH}`]: () => jsonResponse(makeDocList([], { reason: "not_cloned" })),
    });
    renderPicker(["docs/api.md", "specs/auth.md"], onChange);

    const empty = await screen.findByText(msg.picker.notCloned.title);
    expect(screen.getByText(/come from the active repository’s clone/)).toBeInTheDocument();
    const heading = screen.getByText(msg.picker.attachedHeading);
    const attachedRow = screen.getByTitle("docs/api.md");
    expect(empty.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.compareDocumentPosition(attachedRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Absence from an unknown list is not "not found"; the count does not claim a total.
    expect(screen.queryByText("not found")).toBeNull();
    expect(screen.getByText("2 attached")).toBeInTheDocument();
    // Attached paths can still be detached (and moved).
    expect(screen.getByRole("button", { name: "Move down docs/api.md" })).toBeEnabled();
    await user.click(screen.getByRole("checkbox", { name: "Attach docs/api.md" }));
    expect(onChange).toHaveBeenCalledWith(["specs/auth.md"]);
  });

  it("no active repo: same empty state, attached paths kept below (AC-038)", async () => {
    repo.value = { repoId: null, reposLoaded: true };
    renderPicker(["docs/api.md"]);

    const empty = await screen.findByText(msg.picker.noRepo.title);
    expect(screen.getByText(/come from the active repository’s clone/)).toBeInTheDocument();
    expect(empty.compareDocumentPosition(screen.getByTitle("docs/api.md")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("repo with no matching docs: the empty state names the configured search globs (AC-039)", async () => {
    installFetch({
      [`GET ${LIST_PATH}`]: () => jsonResponse(makeDocList([], { globs: ["**/{specs,docs,insights}/**/*.md", "rfcs/*.md"] })),
    });
    renderPicker();

    expect(await screen.findByText(msg.picker.noDocs.title)).toBeInTheDocument();
    expect(screen.getByText(/\*\*\/\{specs,docs,insights\}\/\*\*\/\*\.md, rfcs\/\*\.md/)).toBeInTheDocument();
  });
});
