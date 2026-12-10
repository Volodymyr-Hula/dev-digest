import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { IntlWrapper } from "@/test/intl";
import { TOUR_SHA, tourFixture } from "@/test/onboarding";
import { FileList } from "./FileList";

afterEach(cleanup);

const items = tourFixture().critical_paths;
const LONG = `packages/very/deep/${"nested/".repeat(12)}module-with-a-long-name.ts`;

function renderList(props: Partial<React.ComponentProps<typeof FileList>> = {}) {
  render(
    <IntlWrapper>
      <FileList items={items} repoFullName="acme/payments-api" sha={TOUR_SHA} {...props} />
    </IntlWrapper>,
  );
}

describe("FileList (Critical paths)", () => {
  it("lists path, reason and an Open link per item; links go to the blob at the indexed sha in a new tab (AC-050, AC-054)", () => {
    renderList();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(items.length);

    const first = within(rows[0]!);
    const pathLink = first.getByRole("link", { name: "server/src/app.ts" });
    expect(pathLink).toHaveAttribute("href", `https://github.com/acme/payments-api/blob/${TOUR_SHA}/server/src/app.ts`);
    expect(pathLink).toHaveAttribute("target", "_blank");
    expect(pathLink.getAttribute("rel")).toContain("noopener");
    expect(first.getByText("Builds the Fastify app")).toBeInTheDocument();

    const open = first.getByRole("link", { name: "Open server/src/app.ts on GitHub" });
    expect(open).toHaveTextContent("Open");
    expect(open).toHaveAttribute("href", pathLink.getAttribute("href"));
    expect(open).toHaveAttribute("target", "_blank");
  });

  it("encodes each path segment in the link", () => {
    renderList({ items: [{ path: "docs/my file#1.md", reason: "odd name" }] });
    expect(screen.getByRole("link", { name: "docs/my file#1.md" })).toHaveAttribute(
      "href",
      `https://github.com/acme/payments-api/blob/${TOUR_SHA}/docs/my%20file%231.md`,
    );
  });

  it("exposes the full path of a long entry as its accessible name and tooltip (AC-056)", () => {
    renderList({ items: [{ path: LONG, reason: "long" }] });
    const link = screen.getByRole("link", { name: LONG });
    expect(link).toHaveAttribute("title", LONG);
    expect(link).toHaveAttribute("aria-label", LONG);
  });

  it("shows plain text, no links, when the sha is unknown or the repo is not loaded", () => {
    renderList({ sha: null });
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    const path = screen.getByText("server/src/app.ts");
    expect(path).toHaveAttribute("title", "server/src/app.ts");
    cleanup();

    renderList({ repoFullName: null });
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});
