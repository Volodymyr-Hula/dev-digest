"use client";

import React from "react";
import { Modal } from "@devdigest/ui";

type ModalProps = React.ComponentProps<typeof Modal>;

export type FocusModalProps = Omit<ModalProps, "ariaLabel" | "closeLabel"> & {
  /** Accessible name of the dialog. */
  ariaLabel: string;
  /** Label of the close button. */
  closeLabel: string;
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open modals, oldest first. Only the topmost reacts to Escape and Tab. */
const openModals: HTMLElement[] = [];

/** The innermost of the nested modals, else the latest opened: it gets the keys. */
function isTopmost(root: HTMLElement): boolean {
  const innermost = openModals.filter((m) => !openModals.some((o) => o !== m && m.contains(o)));
  return innermost[innermost.length - 1] === root;
}

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
}

/**
 * The design-system `Modal` plus keyboard behaviour: focus moves into the dialog on mount (content
 * before the close button) and returns to the opener on unmount, Tab cycles inside, Escape closes
 * the topmost modal only.
 */
export function FocusModal({ onClose, ariaLabel, closeLabel, ...rest }: FocusModalProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const onCloseRef = React.useRef(onClose);
  React.useEffect(() => {
    onCloseRef.current = onClose;
  });

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openModals.push(root);

    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    dialog?.setAttribute("tabindex", "-1");
    const all = focusables(root);
    const closeBtn = all.find((el) => el.tagName === "BUTTON" && el.getAttribute("aria-label") === closeLabel);
    // A nested modal that mounted in the same commit has already taken the focus.
    if (!openModals.some((m) => m !== root) || !root.contains(document.activeElement)) {
      (all.find((el) => el !== closeBtn) ?? closeBtn ?? dialog)?.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isTopmost(root)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables(root);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (!root.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const at = openModals.indexOf(root);
      if (at !== -1) openModals.splice(at, 1);
      if (opener?.isConnected) opener.focus();
    };
    // Initial focus must run on mount only, never when `onClose` changes identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={rootRef} style={{ display: "contents" }}>
      <Modal {...rest} onClose={onClose} ariaLabel={ariaLabel} closeLabel={closeLabel} />
    </div>
  );
}
