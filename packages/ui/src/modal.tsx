"use client";

import { Modal } from "@heroui/react";
import { useId, type ReactNode } from "react";

export function GaiaModal({ title, subject, description, children, actions, onClose, isPending = false, cancelAutoFocus = true }: {
  title: string;
  subject?: string;
  description: string;
  children: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  isPending?: boolean;
  cancelAutoFocus?: boolean;
}) {
  const id = useId();

  function close() {
    if (!isPending) onClose();
  }

  return (
    <Modal isOpen onOpenChange={(open) => { if (!open) close(); }}>
      <Modal.Backdrop className="gaia-modal-backdrop" isDismissable={false} isKeyboardDismissDisabled={isPending}>
        <Modal.Container className="gaia-modal-container" scroll="inside">
          <Modal.Dialog className="gaia-modal" aria-describedby={subject ? `${id}-subject ${id}-description` : `${id}-description`}>
            <Modal.Header className="gaia-modal-header">
              <Modal.Heading className="gaia-modal-title" level={1}>{title}</Modal.Heading>
              {subject && <p id={`${id}-subject`}>{subject}</p>}
            </Modal.Header>
            <Modal.Body className="gaia-modal-body">
              <p id={`${id}-description`}>{description}</p>
              {children}
            </Modal.Body>
            <Modal.Footer>
              <button className="gaia-modal-button" type="button" autoFocus={cancelAutoFocus} aria-disabled={isPending} onClick={close}>
                Annuler
              </button>
              {actions}
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
