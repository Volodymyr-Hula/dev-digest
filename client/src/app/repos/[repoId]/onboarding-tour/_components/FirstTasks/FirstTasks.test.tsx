import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { TOUR_SHA, tourFixture } from "@/test/onboarding";
import { FirstTasks } from "./FirstTasks";

afterEach(cleanup);

describe("FirstTasks", () => {
  it("shows title, why and up to three path links per task, each opening the blob at the indexed sha (AC-070, AC-054)", () => {
    const tasks = tourFixture().first_tasks;
    render(<FirstTasks tasks={tasks} repoFullName="acme/payments-api" sha={TOUR_SHA} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    const third = within(rows[2]!);
    expect(third.getByText("Tidy the nav")).toBeInTheDocument();
    expect(third.getByText("Pure UI change")).toBeInTheDocument();
    const links = third.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      `https://github.com/acme/payments-api/blob/${TOUR_SHA}/client/src/vendor/ui/nav.ts`,
      `https://github.com/acme/payments-api/blob/${TOUR_SHA}/client/src/components/app-shell/helpers.ts`,
    ]);
    for (const a of links) expect(a).toHaveAttribute("target", "_blank");

    expect(within(rows[0]!).getAllByRole("link")).toHaveLength(1);
  });

  it("renders three paths of one task and plain text when no sha is known", () => {
    const task = { title: "T", why: "w", paths: ["a.ts", "b.ts", "c.ts"] };
    render(<FirstTasks tasks={[task]} repoFullName="acme/payments-api" sha={TOUR_SHA} />);
    expect(screen.getAllByRole("link")).toHaveLength(3);
    cleanup();

    render(<FirstTasks tasks={[task]} repoFullName="acme/payments-api" sha={null} />);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText("a.ts")).toBeInTheDocument();
  });
});
