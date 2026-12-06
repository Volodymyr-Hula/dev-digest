import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Risk } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { makeRisk } from "@/test/brief";
import { RiskAreas } from "./RiskAreas";

afterEach(cleanup);

const CHANGED = ["src/auth/session.ts", "src/auth/jwt.ts"];

function renderRisks(risks: Risk[], onOpenFile = vi.fn(), changedPaths = CHANGED) {
  render(
    <IntlWrapper>
      <RiskAreas risks={risks} changedPaths={changedPaths} onOpenFile={onOpenFile} />
    </IntlWrapper>,
  );
  return onOpenFile;
}

const rowButton = (title: string) => screen.getByRole("button", { name: new RegExp(title) });

describe("RiskAreas", () => {
  it("renders each risk as a collapsed button row with title, severity text and only the first file ref", () => {
    renderRisks([makeRisk(), makeRisk({ title: "Weak lock", severity: "low", file_refs: [] })]);

    const region = screen.getByRole("region", { name: "Risk areas" });
    const row = within(region).getByRole("button", { name: /Session token never expires/ });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(row).toHaveTextContent("High");
    expect(row).toHaveTextContent("src/auth/session.ts:12-18");
    expect(row).not.toHaveTextContent("src/auth/jwt.ts");

    // second risk: no refs → no ref text; severity text differs
    const second = within(region).getByRole("button", { name: /Weak lock/ });
    expect(second).toHaveTextContent("Low");
    // explanation hidden until expanded
    expect(screen.queryByText(/leaked token stays valid/)).not.toBeInTheDocument();
  });

  it("expanding a row shows the explanation and every ref as a button; collapsing hides them again", async () => {
    const user = userEvent.setup();
    renderRisks([makeRisk()]);

    await user.click(rowButton("Session token never expires"));
    const row = rowButton("Session token never expires");
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/leaked token stays valid forever/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "src/auth/session.ts:12-18" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "src/auth/jwt.ts" })).toBeInTheDocument();

    await user.click(row);
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/leaked token stays valid forever/)).not.toBeInTheDocument();
  });

  it("a ref in the diff opens its file at the first line of the ref (range or bare file)", async () => {
    const user = userEvent.setup();
    const onOpenFile = renderRisks([makeRisk()]);
    await user.click(rowButton("Session token never expires"));

    await user.click(screen.getByRole("button", { name: "src/auth/session.ts:12-18" }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/auth/session.ts", 12);

    await user.click(screen.getByRole("button", { name: "src/auth/jwt.ts" }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/auth/jwt.ts", null);
    expect(onOpenFile).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
  });

  it("a ref to a file outside the PR's diff shows 'File not in this PR's diff' and does not navigate; a later valid ref clears it", async () => {
    const user = userEvent.setup();
    const onOpenFile = renderRisks([makeRisk({ file_refs: ["lib/blast-only.ts:3", "src/auth/jwt.ts:9"] })]);
    await user.click(rowButton("Session token never expires"));

    await user.click(screen.getByRole("button", { name: "lib/blast-only.ts:3" }));
    expect(screen.getByRole("status")).toHaveTextContent("File not in this PR's diff");
    expect(onOpenFile).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "src/auth/jwt.ts:9" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/auth/jwt.ts", 9);
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
  });

  it("shows the empty text when there are no risks, and 'No file references.' for a risk without refs", async () => {
    const user = userEvent.setup();
    renderRisks([]);
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    cleanup();
    renderRisks([makeRisk({ file_refs: [] })]);
    await user.click(rowButton("Session token never expires"));
    expect(screen.getByText("No file references.")).toBeInTheDocument();
  });

  it("renders model text as literal text: an <a href> in the title and <b> in the explanation create no link or element", async () => {
    const user = userEvent.setup();
    renderRisks([
      makeRisk({
        title: '<a href="https://evil.test">click me</a>',
        explanation: "see <b>bold</b> and <script>alert(1)</script>",
        file_refs: ["src/auth/jwt.ts"],
      }),
    ]);

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    const row = screen.getByRole("button", { name: /click me/ });
    expect(row).toHaveTextContent('<a href="https://evil.test">click me</a>');

    await user.click(row);
    const panel = document.getElementById(row.getAttribute("aria-controls")!)!;
    expect(panel).toHaveTextContent("see <b>bold</b> and <script>alert(1)</script>");
    expect(panel.querySelector("b, script")).toBeNull();
  });

  it("shows a kind icon per risk: known kinds get their own icon, an unknown kind falls back to a generic one; severity stays text", () => {
    renderRisks([
      makeRisk({ kind: "auth", title: "Auth risk", severity: "high" }),
      makeRisk({ kind: "AUTH", title: "Auth upper", severity: "medium" }),
      makeRisk({ kind: "weird", title: "Weird risk", severity: "medium" }),
      makeRisk({ kind: "security", title: "Sec risk", severity: "low" }),
    ]);

    const iconOf = (title: string) => rowButton(title).querySelectorAll("svg");
    for (const title of ["Auth risk", "Weird risk", "Sec risk"]) {
      // chevron + kind icon
      expect(iconOf(title)).toHaveLength(2);
    }
    const kindIcon = (title: string) => iconOf(title)[1]!.outerHTML;
    // kind lookup is case-insensitive; different kinds render different icons; unknown ≠ known
    expect(kindIcon("Auth upper")).toBe(kindIcon("Auth risk"));
    expect(kindIcon("Weird risk")).not.toBe(kindIcon("Auth risk"));
    expect(kindIcon("Sec risk")).not.toBe(kindIcon("Auth risk"));
    expect(kindIcon("Weird risk")).not.toBe(kindIcon("Sec risk"));

    expect(rowButton("Auth risk")).toHaveTextContent("High");
    expect(rowButton("Auth upper")).toHaveTextContent("Medium");
    expect(rowButton("Sec risk")).toHaveTextContent("Low");
  });
});
