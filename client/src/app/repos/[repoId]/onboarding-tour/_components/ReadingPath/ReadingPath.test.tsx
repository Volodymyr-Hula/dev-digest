import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { TOUR_SHA, tourFixture } from "@/test/onboarding";
import { ReadingPath } from "./ReadingPath";

afterEach(cleanup);

describe("ReadingPath", () => {
  it("renders an ordered list: 1-based step number, path link at the indexed sha and reason, in reading order (AC-051)", () => {
    const items = tourFixture().reading_path;
    render(<ReadingPath items={items} repoFullName="acme/payments-api" sha={TOUR_SHA} />);

    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    items.forEach((item, i) => {
      const row = within(rows[i]!);
      expect(row.getByText(String(i + 1))).toBeInTheDocument();
      expect(row.getByRole("link", { name: item.path })).toHaveAttribute(
        "href",
        `https://github.com/acme/payments-api/blob/${TOUR_SHA}/${item.path}`,
      );
      expect(row.getByText(item.reason)).toBeInTheDocument();
    });
  });

  it("falls back to plain path text when the sha is unknown", () => {
    render(<ReadingPath items={tourFixture().reading_path} repoFullName="acme/payments-api" sha={null} />);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText("README.md")).toBeInTheDocument();
  });
});
