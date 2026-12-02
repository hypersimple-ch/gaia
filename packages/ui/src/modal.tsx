"use client";

import { Modal } from "@heroui/react";
import { useCallback, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { ActionButton } from "./controls";
import { useScreenTheme } from "./screen-theme";
import { GaiaTableAction } from "./table";

export function restoreTriggerFocus(button: HTMLButtonElement | null) {
  if (!button) return;
  // Let the overlay restore its scope before correcting the grid's fallback to a row.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const document = button.ownerDocument;
    const focused = document.activeElement;
    if (document.hidden || !button.isConnected || focused === button) return;
    const neutral = !focused || focused === document.body || focused === document.documentElement;
    const ownGridFallback = focused?.matches('[role="row"], [role="gridcell"]') && focused.contains(button);
    if (neutral || ownGridFallback) button.focus({ preventScroll: true });
  }));
}

export function GaiaTableModalTrigger({ label, describedBy, children }: {
  label: string;
  describedBy: string;
  children: (onClose: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    restoreTriggerFocus(trigger.current);
  }, []);

  return (
    <>
      <GaiaTableAction ref={trigger} aria-haspopup="dialog" aria-describedby={describedBy} onPress={() => {
        // Pointer activation doesn't focus buttons in every browser.
        trigger.current?.focus({ preventScroll: true });
        setOpen(true);
      }}>
        {label}
      </GaiaTableAction>
      {open && children(close)}
    </>
  );
}

export function GaiaModal({
  title, subject, description, children, actions, onClose, className, headingRef,
  isPending = false, cancelAutoFocus = true, closeLabel = "Annuler",
}: {
  title: string;
  subject?: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  isPending?: boolean;
  cancelAutoFocus?: boolean;
  closeLabel?: string;
  className?: string;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const id = useId();
  const theme = useScreenTheme();
  const describedBy = [subject && `${id}-subject`, description && `${id}-description`].filter(Boolean).join(" ") || undefined;

  function close() {
    if (!isPending) onClose();
  }

  return (
    <Modal isOpen onOpenChange={(open) => { if (!open) close(); }}>
      <Modal.Backdrop className="gaia-modal-backdrop" isDismissable={false} isKeyboardDismissDisabled={isPending}>
        <Modal.Container className="gaia-modal-container" scroll="outside">
          <Modal.Dialog className={className ? `gaia-modal ${className}` : "gaia-modal"} style={theme} aria-describedby={describedBy}>
            <Modal.Header className="gaia-modal-header">
              <Modal.Heading className="gaia-modal-title" level={1} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
                {title}
              </Modal.Heading>
              {subject && <p id={`${id}-subject`}>{subject}</p>}
            </Modal.Header>
            <Modal.Body className="gaia-modal-body">
              {description && <p id={`${id}-description`}>{description}</p>}
              {children}
            </Modal.Body>
            <Modal.Footer>
              <ActionButton className="gaia-modal-button" type="button" autoFocus={cancelAutoFocus} aria-disabled={isPending} onPress={close}>
                {closeLabel}
              </ActionButton>
              {actions}
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
