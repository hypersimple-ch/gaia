"use client";

import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { useCallback, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { ActionButton } from "./controls";
import { nameHiddenCloseButtons } from "./hidden-close";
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

export type GaiaModalAction = {
  id: string;
  label: string;
  variant: "primary" | "secondary" | "destructive";
  autoFocus?: boolean;
  isDisabled?: boolean;
  isPending?: boolean;
  pendingLabel?: string;
  icon?: ReactNode;
} & ({ onPress: () => void; form?: never } | { form: string; onPress?: never });

export function GaiaModal({
  title, subject, description, children, actions, onClose, className, headingRef,
  isPending = false, isOpen = true,
}: {
  title: string;
  subject?: string;
  description?: string;
  children: ReactNode;
  actions: readonly GaiaModalAction[];
  onClose: () => void;
  isPending?: boolean;
  /** Closed, the window leaves in a fade, as a notification does. Unmounted instead, it leaves at once. */
  isOpen?: boolean;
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
    <ModalOverlay isOpen={isOpen} onOpenChange={open => { if (!open) close(); }}
      className="gaia-modal-backdrop" isDismissable={!isPending} isKeyboardDismissDisabled={isPending}>
      <Modal ref={nameHiddenCloseButtons} className="gaia-modal-container" style={theme}>
        <Dialog className={className ? `gaia-modal ${className}` : "gaia-modal"} aria-describedby={describedBy}>
          <header className="gaia-modal-header">
            <Heading slot="title" className="gaia-modal-title" level={1} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
              {title}
            </Heading>
            {subject && <p id={`${id}-subject`}>{subject}</p>}
          </header>
          <div className="gaia-modal-body">
            {description && <p id={`${id}-description`}>{description}</p>}
            {children}
          </div>
          {actions.length > 0 && <footer className="gaia-modal-footer">
            {actions.map(({ id, label, icon, onPress, form, ...button }) => (
              <ActionButton key={id} {...button} size="sm" type={onPress ? "button" : "submit"} form={form}
                aria-disabled={Boolean(onPress && isPending) || undefined} onPress={isPending ? undefined : onPress}>
                {icon}{label}
              </ActionButton>
            ))}
          </footer>}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
