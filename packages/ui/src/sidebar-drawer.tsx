"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Button, Dialog, Modal, ModalOverlay } from "react-aria-components";
import { ExitNotice } from "./modal";
import { useScreenTheme } from "./screen-theme";

/** The drawer of a sidebar, for its application and for what it holds: the way to close it. */
export type GaiaSidebarDrawer = {
  /**
   * Closes the drawer. `then` is called once the drawer has left the page, with the button that opened it: what
   * opens a dialog from the drawer opens it then, and the dialog gives the focus back to that button.
   */
  close(then?: (button: HTMLElement) => void): void;
};

const DrawerContext = createContext<GaiaSidebarDrawer | null>(null);

/**
 * In what a `GaiaSidebar` holds: its drawer while the bar is shown in it (on a phone, open), nothing while the
 * bar is beside the page. A command of the bar that must not answer the focus alone there asks it.
 */
export function useGaiaSidebarDrawer(): GaiaSidebarDrawer | null {
  return useContext(DrawerContext);
}

// What the keyboard reaches, in the order of the page.
const commands = 'a[href], button, input, select, textarea, [tabindex]';

// Opened by the keyboard, the drawer gives the focus to its first command, before the dialog takes it for itself
// (React Aria leaves the focus where it is when the dialog already holds it). The drawer is still out of the
// screen then: the browser must not scroll to it.
function FirstCommand({ wanted }: { wanted: boolean }) {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!wanted) return;
    const first = [...(mark.current?.parentElement?.querySelectorAll<HTMLElement>(commands) ?? [])]
      .find(command => command.tabIndex >= 0 && !command.matches(":disabled") && command.checkVisibility());
    first?.focus({ preventScroll: true });
  }, [wanted]);
  return <span ref={mark} hidden />;
}

/**
 * The bar of a `GaiaSidebar` as a drawer (DESIGN.md, « Tiroir de navigation », #348): a modal window named
 * « Navigation » that comes from the left, as wide as the screen less 64 px (360 px at most), and pushes the
 * page. What is left of the page is a button under the veil of the dialogs, « Fermer la navigation ». Tab stays
 * in the drawer and that strip; Escape closes the drawer once nothing it holds has taken the key.
 */
export function SidebarDrawer({ open, topBarUnder, byKeyboard, control, head, onOpenChange, onExited, onClickCapture, onKeyDown, children }: {
  open: boolean;
  topBarUnder: "48rem" | "60rem";
  /** Opened by the keyboard: the focus goes to the first command, not to the drawer itself. */
  byKeyboard: boolean;
  control: GaiaSidebarDrawer;
  head?: ReactNode;
  onOpenChange: (open: boolean) => void;
  /** The drawer has left the page. */
  onExited: () => void;
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  const theme = useScreenTheme();
  // From the moment React Aria starts the entry: until then the drawer waits out of the screen (on a touch
  // screen, React Aria holds a new window back two frames).
  const [entered, setEntered] = useState(false);

  function keys(event: KeyboardEvent<HTMLElement>) {
    onKeyDown(event);
    // A menu or a dialog opened from the drawer lies outside it, in its own layer: its keys are its own. A
    // field that kept the key (a title being renamed) says so.
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    event.preventDefault();
    onOpenChange(false);
  }

  return (
    <ModalOverlay isOpen={open} onOpenChange={onOpenChange} isKeyboardDismissDisabled className="gaia-drawer-overlay"
      data-top-bar-under={topBarUnder} data-open={(entered && open) || undefined}>
      <Modal className="gaia-drawer-frame" style={theme} onEnter={() => setEntered(true)}>
        <ExitNotice onExited={onExited} />
        <div className="gaia-drawer-keys" onClickCapture={onClickCapture} onKeyDown={keys}>
          {/* While it leaves, the drawer no longer answers: a second press sends nothing more. */}
          <Dialog className="gaia-drawer" aria-label="Navigation" inert={!open}>
            <DrawerContext value={control}>
              <FirstCommand wanted={byKeyboard} />
              {head}
              <div className="gaia-drawer-body">{children}</div>
            </DrawerContext>
          </Dialog>
          {/* A press while the drawer moves turns it back from where it is. */}
          <Button className="gaia-drawer-page" aria-label="Fermer la navigation" onPress={() => onOpenChange(!open)} />
        </div>
      </Modal>
    </ModalOverlay>
  );
}
