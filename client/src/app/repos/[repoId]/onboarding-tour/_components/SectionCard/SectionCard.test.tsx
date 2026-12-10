import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlWrapper, testMessages } from "@/test/intl";
import { SectionCard } from "./SectionCard";

const m = testMessages.onboarding;

afterEach(cleanup);

function renderCard(props: Partial<React.ComponentProps<typeof SectionCard>> = {}) {
  render(
    <IntlWrapper>
      <SectionCard id="critical-paths" icon="Activity" {...props}>
        <p>card content</p>
      </SectionCard>
    </IntlWrapper>,
  );
}

describe("SectionCard", () => {
  it("is expanded on load (AC-009) and the header button toggles it, mirroring aria-expanded (AC-008)", async () => {
    const user = userEvent.setup();
    renderCard();

    const region = screen.getByRole("region", { name: m.sections["critical-paths"] });
    expect(region).toHaveAttribute("id", "critical-paths");
    const toggle = screen.getByRole("button", { name: m.sections["critical-paths"] });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", "critical-paths-body");
    expect(screen.getByText("card content")).toBeVisible();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("card content")).not.toBeVisible();
    expect(document.getElementById("critical-paths-body")).toHaveAttribute("hidden");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("card content")).toBeVisible();
  });

  it("shows 'Nothing grounded for this section' instead of the items when empty (AC-013)", () => {
    renderCard({ empty: true });
    expect(screen.getByText(m.section.empty)).toBeInTheDocument();
    expect(screen.queryByText("card content")).toBeNull();
  });

  it("lets the caller replace the empty text (AC-067 'no setup files')", () => {
    renderCard({ id: "run-locally", empty: true, emptyText: m.section.noSetup });
    expect(screen.getByText(m.section.noSetup)).toBeInTheDocument();
    expect(screen.queryByText(m.section.empty)).toBeNull();
  });
});
