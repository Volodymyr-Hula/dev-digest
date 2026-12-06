import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReviewFocusItem } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { makeFocus } from "@/test/brief";
import { ReviewFocus } from "./ReviewFocus";

afterEach(cleanup);

const CHANGED = ["src/auth/session.ts", "src/api/users.ts"];

function renderFocus(items: ReviewFocusItem[], onOpenFile = vi.fn(), changedPaths = CHANGED) {
  render(
    <IntlWrapper>
      <ReviewFocus items={items} changedPaths={changedPaths} onOpenFile={onOpenFile} />
    </IntlWrapper>,
  );
  return onOpenFile;
}

describe("ReviewFocus", () => {
  it("shows the item count in the header and each item as `file:line — reason`, with the full text in its title", () => {
    const long = "this reason is long enough that the row would be truncated in a narrow column ".repeat(3).trim();
    renderFocus([makeFocus(), makeFocus({ file: "src/api/users.ts", line: 45, reason: long })]);

    const region = screen.getByRole("region", { name: "Review focus" });
    expect(screen.getByTestId("brief-focus-count")).toHaveTextContent("2 items");

    const first = within(region).getByRole("button", { name: /session\.ts:12/ });
    expect(first).toHaveTextContent("src/auth/session.ts:12 — token lifetime is set here");

    const second = within(region).getByRole("button", { name: /users\.ts:45/ });
    expect(second).toHaveAttribute("title", `src/api/users.ts:45 — ${long}`);
  });

  it("uses the singular for one item", () => {
    renderFocus([makeFocus()]);
    expect(screen.getByTestId("brief-focus-count")).toHaveTextContent("1 item");
    expect(screen.getByTestId("brief-focus-count")).not.toHaveTextContent("1 items");
  });

  it("shows the empty text and a zero count when there are no items", () => {
    renderFocus([]);
    expect(screen.getByText("No review focus items.")).toBeInTheDocument();
    expect(screen.getByTestId("brief-focus-count")).toHaveTextContent("0 items");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("clicking an item on a changed file calls onOpenFile(file, line)", async () => {
    const user = userEvent.setup();
    const onOpenFile = renderFocus([makeFocus({ file: "src/api/users.ts", line: 45 })]);

    await user.click(screen.getByRole("button", { name: /users\.ts:45/ }));
    expect(onOpenFile).toHaveBeenCalledTimes(1);
    expect(onOpenFile).toHaveBeenCalledWith("src/api/users.ts", 45);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("clicking an item on a file that is not in the PR's diff (e.g. a blast-radius caller) shows the message and does not navigate", async () => {
    const user = userEvent.setup();
    const onOpenFile = renderFocus([makeFocus({ file: "src/caller-only.ts", line: 3, reason: "caller breaks" })]);

    await user.click(screen.getByRole("button", { name: /caller-only\.ts:3/ }));
    expect(screen.getByRole("status")).toHaveTextContent("File not in this PR's diff");
    expect(onOpenFile).not.toHaveBeenCalled();
  });

  it("renders model text as literal text: <a href> and <b> in a reason create no link or element", () => {
    renderFocus([makeFocus({ reason: '<a href="https://evil.test">x</a> <b>bold</b>' })]);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    const btn = screen.getByRole("button", { name: /session\.ts:12/ });
    expect(btn).toHaveTextContent('<a href="https://evil.test">x</a> <b>bold</b>');
    expect(btn.querySelector("a, b")).toBeNull();
  });
});
