import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlWrapper, testMessages } from "@/test/intl";
import { tourFixture } from "@/test/onboarding";

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), toast: vi.fn() };
vi.mock("@/lib/toast", () => ({ useToast: () => toast }));

import { RunSteps } from "./RunSteps";

const m = testMessages.onboarding;
const steps = tourFixture().run_steps;
const writeText = vi.fn();

/** `userEvent.setup()` installs its own navigator.clipboard, so the mock goes in after it. */
function setup(opts?: Parameters<typeof userEvent.setup>[0]) {
  const user = userEvent.setup(opts);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  render(
    <IntlWrapper>
      <RunSteps steps={steps} />
    </IntlWrapper>,
  );
  return user;
}

beforeEach(() => {
  writeText.mockReset();
  toast.error.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RunSteps", () => {
  it("shows each step's number, command in monospace, source file and a copy control (AC-061)", () => {
    setup();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("pnpm dev").tagName).toBe("CODE");
    expect(screen.getAllByText("from package.json")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Copy command 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy command 2" })).toBeInTheDocument();
  });

  it("copies the step's command and shows 'Copied' for 2 s on that control only (AC-064)", async () => {
    // RTL's async wrapper waits on a (faked) setTimeout, which hangs `user.click` under vitest
    // fake timers, so this one test clicks with fireEvent inside act.
    vi.useFakeTimers();
    setup();
    writeText.mockResolvedValue(undefined);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy command 2" }));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith("pnpm dev");
    // the label changes, the accessible name stays "Copy command <n>" (NFR-04)
    expect(screen.getByRole("button", { name: "Copy command 2" })).toHaveTextContent(m.runSteps.copied);
    expect(screen.getByRole("button", { name: "Copy command 1" })).not.toHaveTextContent(m.runSteps.copied);
    expect(toast.error).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999);
    });
    expect(screen.getByRole("button", { name: "Copy command 2" })).toHaveTextContent(m.runSteps.copied);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.queryByText(m.runSteps.copied)).toBeNull();
    expect(screen.getByRole("button", { name: "Copy command 2" })).toBeInTheDocument();
  });

  it("shows an error toast and no 'Copied' when the clipboard rejects (AC-065, EC-13)", async () => {
    const user = setup();
    writeText.mockRejectedValue(new Error("denied"));

    await user.click(screen.getByRole("button", { name: "Copy command 1" }));

    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(m.toast.copyFailed));
    expect(m.toast.copyFailed).toBe("Couldn’t copy to clipboard");
    expect(screen.queryByText(m.runSteps.copied)).toBeNull();
  });

  it("shows an error toast when the Clipboard API does not exist at all (insecure context)", async () => {
    const user = setup();
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });

    await user.click(screen.getByRole("button", { name: "Copy command 1" }));

    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(m.toast.copyFailed));
  });
});
