"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button, Dialog, Modal, ModalOverlay } from "react-aria-components";
import { startDrawerSwipe, type DrawerSwipe } from "./drawer-swipe";
import { ExitNotice } from "./modal";
import { useScreenTheme } from "./screen-theme";

/** The drawer of a sidebar, for its application and for what it holds: the way to close it. */
export type GaiaSidebarDrawer = {
  /**
   * Closes the drawer. `then` is called once the drawer has left the page and the bar holds again what it
   * showed, with the button that opened the drawer: what opens a dialog from the drawer opens it then, and the
   * dialog gives the focus back to that button.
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

// The press that ends a swipe chooses nothing: the click a browser makes of it stops before the page hears it.
function swallowNextClick() {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 80);
}

/**
 * A finger slides the open drawer to the left (drawer-swipe.ts decides what is a swipe, and whether it closes):
 * the frame, the page and the veil follow it, without any transition, by the styles written here on the
 * elements themselves. When the finger lifts, those styles are taken away and the stylesheet leads the three to
 * where they go, from where they are: closed (`close`) or open again. A mouse slides nothing, and nothing
 * slides under reduced motion. Listens on the frame of the drawer; returns the way to stop.
 */
function followFinger(frame: HTMLElement, close: () => void): () => void {
  const overlay = frame.parentElement;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let held: { pointer: number; swipe: DrawerSwipe; width: number } | null = null;
  const at = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY, time: event.timeStamp });

  function place(offset: number | null, width = 0) {
    frame.style.translate = offset === null ? "" : `${offset}px 0`;
    for (const page of document.querySelectorAll<HTMLElement>(".gaia-screen")) page.style.translate = offset === null ? "" : `${width + offset}px 0`;
    const veil = frame.querySelector<HTMLElement>(".gaia-drawer-page");
    if (veil) veil.style.opacity = offset === null ? "" : String(1 + offset / width);
    overlay?.toggleAttribute("data-dragging", offset !== null);
  }
  function down(event: PointerEvent) {
    if (held || event.pointerType === "mouse" || !event.isPrimary || reduced.matches || !overlay?.hasAttribute("data-open")) return;
    const width = frame.querySelector(".gaia-drawer")?.getBoundingClientRect().width;
    if (width) held = { pointer: event.pointerId, swipe: startDrawerSwipe(at(event), width), width };
  }
  function move(event: PointerEvent) {
    if (event.pointerId !== held?.pointer) return;
    const sliding = held.swipe.sliding;
    const offset = held.swipe.move(at(event));
    if (offset === null) return;
    // The press under the finger is given up: React Aria hears it from the document, as when a browser takes
    // a gesture for itself.
    if (!sliding) document.dispatchEvent(new PointerEvent("pointercancel", { pointerId: event.pointerId, pointerType: event.pointerType, bubbles: true }));
    place(offset, held.width);
  }
  function lift(event: PointerEvent) {
    if (event.pointerId !== held?.pointer) return;
    const { swipe } = held;
    held = null;
    if (!swipe.sliding) return;
    const closes = event.type === "pointerup" && swipe.release(event.timeStamp);
    swallowNextClick();
    // First the styles of the finger leave, then the drawer is told: the transition starts from where it is.
    place(null);
    if (closes) close();
  }
  const heard = [["pointerdown", down], ["pointermove", move], ["pointerup", lift], ["pointercancel", lift]] as const;
  for (const [type, listener] of heard) frame.addEventListener(type, listener);
  return () => {
    for (const [type, listener] of heard) frame.removeEventListener(type, listener);
    if (held?.swipe.sliding) place(null);
  };
}

/**
 * The bar of a `GaiaSidebar` as a drawer (DESIGN.md, « Tiroir de navigation », #348): a modal window named
 * « Navigation » that comes from the left, as wide as the screen less 64 px (360 px at most), and pushes the
 * page. What is left of the page is a button under the veil of the dialogs, « Fermer la navigation ». Tab stays
 * in the drawer and that strip; Escape closes the drawer once nothing it holds has taken the key; a finger slides
 * it shut.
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
  // What opens and closes the drawer now, for what listens since the drawer showed.
  const openChange = useRef(onOpenChange);
  openChange.current = onOpenChange;
  const frame = useRef<HTMLElement | null>(null);
  const swipe = useCallback((element: HTMLDivElement | null) => {
    frame.current = element;
    if (!element) return undefined;
    // React Aria looks for the transition of the frame as soon as it is told: the drawer is closed at once.
    const stop = followFinger(element, () => flushSync(() => openChange.current(false)));
    return () => {
      frame.current = null;
      stop();
    };
  }, []);

  // What had the focus may be gone, and the focus with it: a dialog opened from a menu of the drawer closes, and
  // the entry it would give the focus back to is no longer there. The key then reaches the page, not the drawer:
  // Escape closes the drawer all the same, unless a window opened above it holds it out of reach.
  useEffect(() => {
    if (!open) return;
    const lost = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (document.activeElement && document.activeElement !== document.body) return;
      if (!frame.current || frame.current.closest('[inert], [aria-hidden="true"]')) return;
      event.preventDefault();
      openChange.current(false);
    };
    document.addEventListener("keydown", lost);
    return () => document.removeEventListener("keydown", lost);
  }, [open]);

  // The focus does not stay on the page the drawer holds out of reach: once what the drawer holds, or a window
  // opened above it, has left the page (a conversation deleted from its menu, its line gone when the dialog that
  // confirmed it closes), the drawer takes the focus nothing was given, as when a press opens it. Two frames
  // later: a window that leaves gives the focus back in the next one.
  useEffect(() => {
    if (!open) return;
    let waiting = 0;
    const takeLostFocus = () => {
      const drawer = frame.current?.querySelector<HTMLElement>(".gaia-drawer");
      if (!drawer || (document.activeElement && document.activeElement !== document.body)) return;
      if (drawer.closest('[inert], [aria-hidden="true"]')) return;
      drawer.focus({ preventScroll: true });
    };
    const changed = () => {
      cancelAnimationFrame(waiting);
      waiting = requestAnimationFrame(() => { waiting = requestAnimationFrame(takeLostFocus); });
    };
    // A menu and a dialog are in a layer of their own, in the body; the rest is in the drawer.
    const observer = new MutationObserver(changed);
    observer.observe(document.body, { childList: true });
    if (frame.current) observer.observe(frame.current, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(waiting);
    };
  }, [open]);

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
      <Modal ref={swipe} className="gaia-drawer-frame" style={theme} onEnter={() => setEntered(true)}>
        <ExitNotice onExited={onExited} />
        <div className="gaia-drawer-keys" onClickCapture={onClickCapture} onKeyDown={keys}>
          {/* While it leaves, the drawer no longer answers: a second press sends nothing more. */}
          <Dialog className="gaia-drawer" aria-label="Navigation" inert={!open}>
            <DrawerContext.Provider value={control}>
              <FirstCommand wanted={byKeyboard} />
              {head}
              <div className="gaia-drawer-body">{children}</div>
            </DrawerContext.Provider>
          </Dialog>
          {/* A press while the drawer moves turns it back from where it is. */}
          <Button className="gaia-drawer-page" aria-label="Fermer la navigation" onPress={() => onOpenChange(!open)} />
        </div>
      </Modal>
    </ModalOverlay>
  );
}
