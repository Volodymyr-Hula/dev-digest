import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FocusModal } from "./FocusModal";

/** Both eval modals build on FocusModal; this covers NFR-08 once, for the shared behaviour. */

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Harness({ onClosed }: { onClosed?: () => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div>
      <button onClick={() => setOpen(true)}>Open modal</button>
      {open && (
        <FocusModal
          title="Edit case"
          ariaLabel="Edit case dialog"
          closeLabel="Close dialog"
          onClose={() => {
            onClosed?.();
            setOpen(false);
          }}
          footer={<button>Save</button>}
        >
          <label>
            Name
            <input />
          </label>
          <button>Middle action</button>
        </FocusModal>
      )}
    </div>
  );
}

describe("FocusModal (NFR-08)", () => {
  it("NFR-08: moves focus into the dialog on open, to content before the close button", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open modal" }));

    // The dialog is named for assistive tech.
    const dialog = screen.getByRole("dialog", { name: "Edit case dialog" });
    // Focus is inside it, on the first content control rather than on the close button.
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
  });

  it("NFR-08: Tab and Shift+Tab cycle inside the dialog and never reach the page behind it", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open modal" }));
    const dialog = screen.getByRole("dialog");

    // Tab from the field walks the content, then the footer button.
    await user.tab();
    expect(screen.getByRole("button", { name: "Middle action" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    // Tab from the last control wraps to the first (the close button in the header), not out of the dialog.
    await user.tab();
    expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    // Shift+Tab from the first control wraps to the last one.
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    // The opener behind the dialog never got focus.
    expect(screen.getByRole("button", { name: "Open modal" })).not.toHaveFocus();
  });

  it("NFR-08: Escape closes the dialog and focus returns to the control that opened it", async () => {
    const user = userEvent.setup();
    const onClosed = vi.fn();
    render(<Harness onClosed={onClosed} />);
    const opener = screen.getByRole("button", { name: "Open modal" });
    await user.click(opener);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    // The close handler ran once and the dialog is gone.
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    // Focus is back on the opener.
    expect(opener).toHaveFocus();
  });

  it("NFR-08: the close button closes it and focus also returns to the opener", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open modal" });
    await user.click(opener);

    await user.click(screen.getByRole("button", { name: "Close dialog" }));

    // Closed through the visible control, focus restored.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });

  it("AC-031: Escape asks the owner to close and does not close by itself, so a dirty form can veto it", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn(); // owner keeps the dialog open (e.g. shows "Discard changes?")
    render(
      <FocusModal title="Dirty" ariaLabel="Dirty dialog" closeLabel="Close dirty" onClose={onClose}>
        <input aria-label="Field" />
      </FocusModal>,
    );

    await user.keyboard("{Escape}");

    // The owner was asked once; the modal stays because only the owner unmounts it.
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { name: "Dirty dialog" })).toBeInTheDocument();
  });

  it("NFR-08: with two nested modals Escape closes only the topmost one", async () => {
    const user = userEvent.setup();
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    render(
      <FocusModal title="Outer" ariaLabel="Outer dialog" closeLabel="Close outer" onClose={closeOuter}>
        <input aria-label="Outer field" />
        <FocusModal title="Inner" ariaLabel="Inner dialog" closeLabel="Close inner" onClose={closeInner}>
          <input aria-label="Inner field" />
        </FocusModal>
      </FocusModal>,
    );

    await user.keyboard("{Escape}");

    // Only the inner (confirm) dialog reacts; the outer one is untouched.
    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });
});
