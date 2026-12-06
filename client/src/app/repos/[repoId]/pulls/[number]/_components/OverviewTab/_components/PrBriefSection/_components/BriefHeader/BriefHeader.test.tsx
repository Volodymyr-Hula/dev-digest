import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrBrief } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { makeBrief } from "@/test/brief";
import { BriefHeader } from "./BriefHeader";

afterEach(cleanup);

function renderHeader(props: { brief: PrBrief | null; stale?: boolean; pending?: boolean; onRefresh?: () => void }) {
  return render(
    <IntlWrapper>
      <BriefHeader brief={props.brief} stale={props.stale ?? false} pending={props.pending ?? false} onRefresh={props.onRefresh ?? vi.fn()} />
    </IntlWrapper>,
  );
}

describe("BriefHeader", () => {
  it("shows the generation meta (model, tokens in → out, cost, age) and a Refresh button that fires onRefresh", async () => {
    const onRefresh = vi.fn();
    const user = userEvent.setup();
    renderHeader({ brief: makeBrief({ model: "gpt-4o-mini", tokens_in: 8200, tokens_out: 1300, cost_usd: 0.0123 }), onRefresh });

    // generated 3h ago by the fixture
    expect(screen.getByTestId("brief-meta")).toHaveTextContent("gpt-4o-mini · 8.2K → 1.3K · $0.012 · 3h");
    expect(screen.queryByTestId("brief-outdated")).not.toBeInTheDocument();
    expect(screen.queryByTestId("brief-missing")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Refresh brief" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("shows the Outdated badge with the first 7 characters of the head sha only when stale", () => {
    const brief = makeBrief({ head_sha: "abc1234def5678" });
    renderHeader({ brief, stale: true });
    expect(screen.getByTestId("brief-outdated")).toHaveTextContent("Outdated — generated for abc1234");
    expect(screen.getByTestId("brief-outdated")).not.toHaveTextContent("abc1234d");

    cleanup();
    renderHeader({ brief, stale: false });
    expect(screen.queryByText(/Outdated/)).not.toBeInTheDocument();
  });

  it("lists the missing inputs in 'Generated without: …' and shows nothing when none are missing", () => {
    renderHeader({ brief: makeBrief({ missing_inputs: ["intent", "blast", "description", "specs"] }) });
    expect(screen.getByTestId("brief-missing")).toHaveTextContent(
      "Generated without: intent, blast radius, PR description, specs",
    );

    cleanup();
    renderHeader({ brief: makeBrief({ missing_inputs: ["specs"] }) });
    expect(screen.getByTestId("brief-missing")).toHaveTextContent("Generated without: specs");
  });

  it("disables Refresh while a request is pending, and renders no Refresh or meta before the first brief", () => {
    renderHeader({ brief: makeBrief(), pending: true });
    expect(screen.getByRole("button", { name: "Refresh brief" })).toBeDisabled();

    cleanup();
    renderHeader({ brief: null });
    expect(screen.getByText("PR Brief")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh brief" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("brief-meta")).not.toBeInTheDocument();
  });

  it("renders an unknown cost as an em dash, not $0", () => {
    renderHeader({ brief: makeBrief({ cost_usd: null }) });
    expect(screen.getByTestId("brief-meta")).toHaveTextContent("—");
    expect(screen.getByTestId("brief-meta")).not.toHaveTextContent("$0");
  });
});
