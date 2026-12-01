import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlWrapper, testMessages } from "@/test/intl";
import { makeCaller, makeImpact } from "@/test/blast";
import { BlastTree } from "./BlastTree";

afterEach(cleanup);

const msg = testMessages.blast;

const REPO = "acme/payments-api";
const SHA = "abc123def456";

function renderTree(props: Partial<React.ComponentProps<typeof BlastTree>> = {}) {
  return render(
    <IntlWrapper>
      <BlastTree downstream={[makeImpact()]} limit={20} repoFullName={REPO} headSha={SHA} {...props} />
    </IntlWrapper>,
  );
}

describe("BlastTree", () => {
  it("collapses and expands a symbol node, toggling aria-expanded and hiding its callers", async () => {
    const user = userEvent.setup();
    renderTree({
      downstream: [makeImpact({ symbol: "verifyJwt", endpoints_affected: ["POST /login"] })],
    });

    // Open by default.
    const toggle = screen.getByRole("button", { name: "Collapse verifyJwt" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "src/auth/session.ts:42" })).toBeInTheDocument();
    expect(screen.getByText("POST /login")).toBeInTheDocument();

    await user.click(toggle);
    const collapsed = screen.getByRole("button", { name: "Expand verifyJwt" });
    expect(collapsed).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "src/auth/session.ts:42" })).toBeNull();
    expect(screen.queryByText("POST /login")).toBeNull();

    await user.click(collapsed);
    expect(screen.getByRole("button", { name: "Collapse verifyJwt" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "src/auth/session.ts:42" })).toBeInTheDocument();
  });

  it("collapsing one symbol leaves the other symbols open", async () => {
    const user = userEvent.setup();
    renderTree({
      downstream: [
        makeImpact({ symbol: "alpha", file: "src/a.ts", callers: [makeCaller({ name: "a1", file: "src/x.ts", line: 1 })] }),
        makeImpact({ symbol: "beta", file: "src/b.ts", callers: [makeCaller({ name: "b1", file: "src/y.ts", line: 2 })] }),
      ],
    });
    await user.click(screen.getByRole("button", { name: "Collapse alpha" }));
    expect(screen.queryByRole("link", { name: "src/x.ts:1" })).toBeNull();
    expect(screen.getByRole("link", { name: "src/y.ts:2" })).toBeInTheDocument();
  });

  it("links a caller to the exact GitHub blob URL at the head SHA with #L<line>, in a new tab (SC-007)", () => {
    renderTree({
      downstream: [
        makeImpact({ callers: [makeCaller({ file: "src/routes/login.ts", line: 17 })] }),
      ],
    });
    const link = screen.getByRole("link", { name: "src/routes/login.ts:17" });
    expect(link).toHaveAttribute("href", `https://github.com/acme/payments-api/blob/${SHA}/src/routes/login.ts#L17`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it.each([
    ["repoFullName", { repoFullName: null }],
    ["headSha", { headSha: null }],
  ] as const)("renders callers as plain text (no link) when %s is unknown", (_name, props) => {
    renderTree({ downstream: [makeImpact({ callers: [makeCaller({ file: "src/routes/login.ts", line: 17 })] })], ...props });
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("src/routes/login.ts:17")).toBeInTheDocument();
  });

  it("renders endpoints and crons in separate groups", () => {
    renderTree({
      downstream: [
        makeImpact({ endpoints_affected: ["GET /pulls", "POST /login"], crons_affected: ["0 3 * * *", "job:reindex"] }),
      ],
    });
    // No role or label exists for a chip group, so its container id is the only way to scope a group.
    const endpoints = screen.getByTestId("blast-endpoints");
    const crons = screen.getByTestId("blast-crons");
    expect(within(endpoints).getByText(msg.endpoints)).toBeInTheDocument();
    expect(within(crons).getByText(msg.crons)).toBeInTheDocument();
    expect(endpoints).not.toBe(crons);
    expect(within(endpoints).getByText("GET /pulls")).toBeInTheDocument();
    expect(within(endpoints).getByText("POST /login")).toBeInTheDocument();
    expect(within(endpoints).queryByText("job:reindex")).toBeNull();
    expect(within(crons).getByText("0 3 * * *")).toBeInTheDocument();
    expect(within(crons).getByText("job:reindex")).toBeInTheDocument();
    expect(within(crons).queryByText("GET /pulls")).toBeNull();
  });

  it("shows no endpoint or cron group when the symbol has none, and only the group that has data", () => {
    renderTree({ downstream: [makeImpact({ endpoints_affected: ["GET /pulls"], crons_affected: [] })] });
    expect(screen.getByText(msg.endpoints)).toBeInTheDocument();
    expect(screen.getByText("GET /pulls")).toBeInTheDocument();
    expect(screen.queryByText(msg.crons)).toBeNull();
  });

  it("takes the top-N hint from the limit prop, never a hard-coded 20", () => {
    const truncated = [makeImpact({ callers_truncated: true })];
    const { unmount } = renderTree({ downstream: truncated, limit: 7 });
    expect(screen.getByText("Top 7 callers shown")).toBeInTheDocument();
    expect(screen.queryByText(/Top 20/)).toBeNull();
    unmount();

    renderTree({ downstream: truncated, limit: 50 });
    expect(screen.getByText("Top 50 callers shown")).toBeInTheDocument();
  });

  it("shows no top-N hint when callers were not truncated or the limit is unknown", () => {
    const { unmount } = renderTree({ downstream: [makeImpact({ callers_truncated: false })], limit: 20 });
    expect(screen.queryByText(/callers shown/)).toBeNull();
    unmount();

    renderTree({ downstream: [makeImpact({ callers_truncated: true })], limit: undefined });
    expect(screen.queryByText(/callers shown/)).toBeNull();
  });

  it("shows the caller count with plural forms and a 'no callers' note for an uncalled symbol", () => {
    renderTree({
      downstream: [
        makeImpact({ symbol: "one", file: "src/one.ts", callers: [makeCaller()] }),
        makeImpact({ symbol: "none", file: "src/none.ts", callers: [] }),
        makeImpact({
          symbol: "two",
          file: "src/two.ts",
          callers: [makeCaller({ name: "a", file: "src/a.ts" }), makeCaller({ name: "b", file: "src/b.ts" })],
        }),
      ],
    });
    expect(screen.getByRole("button", { name: "Collapse one" })).toHaveTextContent("1 caller");
    expect(screen.getByRole("button", { name: "Collapse none" })).toHaveTextContent("0 callers");
    expect(screen.getByRole("button", { name: "Collapse two" })).toHaveTextContent("2 callers");
    expect(screen.getByText("No callers")).toBeInTheDocument();
  });
});
