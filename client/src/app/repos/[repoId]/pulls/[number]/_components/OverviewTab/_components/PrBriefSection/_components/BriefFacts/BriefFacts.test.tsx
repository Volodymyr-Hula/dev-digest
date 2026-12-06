import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { IntlWrapper } from "@/test/intl";
import { makeBrief } from "@/test/brief";
import { BriefFacts } from "./BriefFacts";

afterEach(cleanup);

const brief = makeBrief();

function renderFacts(intent: typeof brief.intent, blast: typeof brief.blast, children?: React.ReactNode) {
  return render(
    <IntlWrapper>
      <BriefFacts intent={intent} blast={blast}>
        {children}
      </BriefFacts>
    </IntlWrapper>,
  );
}

describe("BriefFacts", () => {
  it("renders the intent block (text, in/out of scope) and the blast block (summary, counts), with children under the intent", () => {
    renderFacts(brief.intent, brief.blast, <div data-testid="child">risk areas here</div>);

    const intent = screen.getByRole("region", { name: "Intent" });
    expect(within(intent).getByText("Protect the API from bursts")).toBeInTheDocument();
    expect(within(intent).getByText("limiter middleware")).toBeInTheDocument();
    expect(within(intent).getByText("billing")).toBeInTheDocument();

    const blast = screen.getByRole("region", { name: "Blast radius" });
    expect(within(blast).getByText("Touches the auth middleware.")).toBeInTheDocument();
    expect(screen.getByTestId("brief-blast-counts")).toHaveTextContent("3 symbols · 7 callers · 2 endpoints · 1 crons");

    expect(screen.getByTestId("child")).toBeInTheDocument();
  });

  it("hides the intent block when intent is null and the blast block when blast is null (the other stays)", () => {
    renderFacts(null, brief.blast, <div data-testid="child" />);
    expect(screen.queryByRole("region", { name: "Intent" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Blast radius" })).toBeInTheDocument();
    // the risk areas (children) still render when intent is missing
    expect(screen.getByTestId("child")).toBeInTheDocument();

    cleanup();
    renderFacts(brief.intent, null);
    expect(screen.getByRole("region", { name: "Intent" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Blast radius" })).not.toBeInTheDocument();

    cleanup();
    renderFacts(null, null);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("shows 'None' for an empty scope list and omits the counts line when the blast has no counts", () => {
    renderFacts(
      { intent: "x", in_scope: [], out_of_scope: [] },
      { changed_symbols: [], downstream: [], summary: "" },
    );
    expect(screen.getAllByText("None")).toHaveLength(2);
    expect(screen.queryByTestId("brief-blast-counts")).not.toBeInTheDocument();
  });
});
