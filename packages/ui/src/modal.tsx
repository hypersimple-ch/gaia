"use client";

import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { createContext, Fragment, useCallback, useContext, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { ActionButton } from "./controls";
import { nameHiddenCloseButtons } from "./hidden-close";
import { useScreenTheme } from "./screen-theme";
import { GaiaTableAction } from "./table";

export function restoreTriggerFocus(button: HTMLElement | null) {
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

// Whether the GaiaModal a trigger renders is open, for a GaiaModal that is not told with isOpen.
const ModalOpen = createContext<boolean | undefined>(undefined);

export function GaiaTableModalTrigger({ label, describedBy, children }: {
  label: string;
  describedBy: string;
  children: (onClose: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Each opening renders its dialog afresh; closed, the dialog stays until it has played its exit.
  const [opening, setOpening] = useState(0);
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
        setOpening(count => count + 1);
        setOpen(true);
      }}>
        {label}
      </GaiaTableAction>
      {opening > 0 && <ModalOpen value={open}><Fragment key={opening}>{children(close)}</Fragment></ModalOpen>}
    </>
  );
}

/**
 * Renders a dialog for `value` while it is set (an action, the row it acts on…), and keeps rendering it with its last
 * value while its GaiaModal plays its exit: the screen may forget the value as soon as the dialog closes. Each new
 * value renders a fresh dialog. The GaiaModal inside is open while `value` is set, without being told with isOpen.
 */
export function GaiaModalPresence<T>({ value, children }: {
  value: T | null | undefined | false;
  children: (value: T) => ReactNode;
}) {
  const [shown, setShown] = useState<{ value?: T; open: boolean; opening: number }>({ open: false, opening: 0 });
  // A new value, or the same one given again after a close, is a new opening; decided as it renders (React renders
  // again at once with the new state).
  if (value && (!shown.open || value !== shown.value)) setShown({ value, open: true, opening: shown.opening + 1 });
  else if (!value && shown.open) setShown({ ...shown, open: false });
  if (shown.value === undefined) return null;
  return <ModalOpen value={Boolean(value)}><Fragment key={shown.opening}>{children(shown.value)}</Fragment></ModalOpen>;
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
  isPending = false, isOpen: isOpenGiven,
}: {
  title: string;
  subject?: string;
  description?: string;
  children: ReactNode;
  actions: readonly GaiaModalAction[];
  onClose: () => void;
  isPending?: boolean;
  /** Closed, the window plays its exit, then the focus goes back to the command that opened it. Unmounted
   *  instead, it would leave at once: every dialog is closed this way. */
  isOpen?: boolean;
  className?: string;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const openedByTrigger = useContext(ModalOpen);
  const isOpen = isOpenGiven ?? openedByTrigger ?? true;
  const id = useId();
  const theme = useScreenTheme();
  // While it leaves, the window shows what it showed open, even if the screen has already forgotten it (DESIGN.md:
  // a dialog leaves with what it showed). It is inert then: a second click or Enter sends nothing more.
  const current = { title, subject, description, children, actions, className };
  const shown = useRef(current);
  if (isOpen) shown.current = current;
  const view = isOpen ? current : shown.current;
  const describedBy = [view.subject && `${id}-subject`, view.description && `${id}-description`].filter(Boolean).join(" ") || undefined;

  function close() {
    if (!isPending && isOpen) onClose();
  }

  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={open => { if (!open) close(); }}
      className="gaia-modal-backdrop" isDismissable={!isPending} isKeyboardDismissDisabled={isPending}>
      <Modal ref={nameHiddenCloseButtons} className="gaia-modal-container" style={theme}>
        <Dialog className={view.className ? `gaia-modal ${view.className}` : "gaia-modal"} aria-describedby={describedBy} inert={!isOpen}>
          <header className="gaia-modal-header">
            <Heading slot="title" className="gaia-modal-title" level={1} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
              {view.title}
            </Heading>
            {view.subject && <p id={`${id}-subject`}>{view.subject}</p>}
          </header>
          <div className="gaia-modal-body">
            {view.description && <p id={`${id}-description`}>{view.description}</p>}
            {view.children}
          </div>
          {view.actions.length > 0 && <footer className="gaia-modal-footer">
            {view.actions.map(({ id, label, icon, onPress, form, ...button }) => (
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
