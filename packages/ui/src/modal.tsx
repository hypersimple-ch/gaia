"use client";

import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { createContext, Fragment, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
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

// What a GaiaModalPresence tells the GaiaModal it renders: whether it is open, and what to call once the window
// has left the page.
type Presence = { isOpen: boolean; onExited: () => void };
const ModalPresence = createContext<Presence | undefined>(undefined);

export function GaiaTableModalTrigger({ label, describedBy, children }: {
  label: string;
  describedBy: string;
  children: (onClose: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Each opening renders its dialog afresh.
  const [opening, setOpening] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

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
      <GaiaModalPresence value={open ? opening : null} onExited={() => restoreTriggerFocus(trigger.current)}>
        {() => children(close)}
      </GaiaModalPresence>
    </>
  );
}

/**
 * Renders a dialog for `value` while it is given (an action, the row it acts on…; not given: `undefined`, `null` or
 * `false`), and keeps rendering it with its last value while its GaiaModal plays its exit: the screen may forget the
 * value as soon as the dialog closes. Once the window has left the page, the dialog is unmounted. Each new value
 * renders a fresh dialog. The GaiaModal inside is open while `value` is given, without being told with isOpen.
 * `onExited` is called once the window has left, as its focus scope gives the focus back: the moment to correct
 * where the focus went (restoreTriggerFocus).
 */
export function GaiaModalPresence<T>({ value, children, onExited: exited }: {
  value: T | null | undefined | false;
  children: (value: T) => ReactNode;
  onExited?: () => void;
}) {
  const given = value !== undefined && value !== null && value !== false;
  const [shown, setShown] = useState<{ value?: T; open: boolean; opening: number }>({ open: false, opening: 0 });
  // A new value, or the same one given again after a close, is a new opening; decided as it renders (React renders
  // again at once with the new state).
  if (given && (!shown.open || value !== shown.value)) setShown({ value, open: true, opening: shown.opening + 1 });
  else if (!given && shown.open) setShown({ ...shown, open: false });
  // Called by the GaiaModal once its window has left; an opening meanwhile keeps the dialog.
  const latest = useRef({ given, exited });
  useEffect(() => { latest.current = { given, exited }; });
  const onExited = useCallback(() => {
    if (latest.current.given) return;
    setShown(current => (current.open ? current : { opening: current.opening, open: false }));
    latest.current.exited?.();
  }, []);
  if (shown.value === undefined) return null;
  return (
    <ModalPresence value={{ isOpen: given, onExited }}>
      <Fragment key={shown.opening}>{children(shown.value)}</Fragment>
    </ModalPresence>
  );
}

// Rendered inside a window: tells, when the window has left the page (a GaiaModalPresence, the drawer of the bar).
export function ExitNotice({ onExited }: { onExited: () => void }) {
  const latest = useRef(onExited);
  useEffect(() => { latest.current = onExited; }, [onExited]);
  useEffect(() => () => latest.current(), []);
  return null;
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
  isPending = false, hasUnsavedText = false, isOpen: isOpenGiven,
}: {
  title: string;
  subject?: string;
  description?: string;
  children: ReactNode;
  actions: readonly GaiaModalAction[];
  onClose: () => void;
  isPending?: boolean;
  /** A text field of the dialog differs from what it was at the opening (spaces around it aside): only the
   *  actions of the footer close the dialog. */
  hasUnsavedText?: boolean;
  /** Closed, the window plays its exit, then the focus goes back to the command that opened it. Unmounted
   *  instead, it would leave at once: every dialog is closed this way. */
  isOpen?: boolean;
  className?: string;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const presence = useContext(ModalPresence);
  const isOpen = isOpenGiven ?? presence?.isOpen ?? true;
  const id = useId();
  const theme = useScreenTheme();
  // While it leaves, the window shows what it showed open, even if the screen has already forgotten it (DESIGN.md:
  // a dialog leaves with what it showed). It is inert then: a second click or Enter sends nothing more.
  const current = { title, subject, description, children, actions, className };
  const shown = useRef(current);
  if (isOpen) shown.current = current;
  const view = isOpen ? current : shown.current;
  const describedBy = [view.subject && `${id}-subject`, view.description && `${id}-description`].filter(Boolean).join(" ") || undefined;

  // A page left with a window on it removes the window at once, without its exit: the document may be kept in
  // the history of the browser as it stands (an invitation link must not stay in it). Shown again from there, the
  // page shows the window again if it is still open.
  const [pageLeft, setPageLeft] = useState(false);
  useEffect(() => {
    const hide = () => flushSync(() => setPageLeft(true));
    const show = () => setPageLeft(false);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, []);

  function close() {
    if (!isPending && !hasUnsavedText && isOpen) onClose();
  }

  if (pageLeft) return presence && !isOpen ? <ExitNotice onExited={presence.onExited} /> : null;

  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={open => { if (!open) close(); }}
      className="gaia-modal-backdrop" isDismissable={!isPending && !hasUnsavedText}
      // Not for an unsaved text: React Aria takes Escape and close() refuses it. Disabled, the key would go on to
      // the page and close what is open behind the dialog (« Navigation », on a phone).
      isKeyboardDismissDisabled={isPending}
      // The press beside the dialog that close() refuses leaves the focus where it is.
      onMouseDown={event => { if (hasUnsavedText && event.target === event.currentTarget) event.preventDefault(); }}>
      <Modal ref={nameHiddenCloseButtons} className="gaia-modal-container" style={theme}>
        {presence && <ExitNotice onExited={presence.onExited} />}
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
