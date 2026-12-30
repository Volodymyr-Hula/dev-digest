"use client";

import React from "react";
import { Button } from "@devdigest/ui";
import { FocusModal } from "@/components/focus-modal";
import { s } from "./styles";

/** A question over the wizard. The safe answer comes first, so it gets the focus; Escape gives it too. */
export function ConfirmDialog({
  title,
  body,
  cancelLabel,
  confirmLabel,
  closeLabel,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  cancelLabel: string;
  confirmLabel: string;
  closeLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <FocusModal width={480} title={title} ariaLabel={title} closeLabel={closeLabel} onClose={onCancel}>
      <div style={s.wrap}>
        <p style={s.body}>{body}</p>
        <div style={s.actions}>
          <Button kind="secondary" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button kind="danger" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </FocusModal>
  );
}
