"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, type PopoverProps } from "react-aria-components";
import { Popover } from "./hidden-close";
import { Pictogram } from "./notice";
import { useScreenTheme } from "./screen-theme";

/**
 * Discreet info icon button that reveals explanatory copy in a floating overlay on hover, focus, or press.
 * Escape closes the overlay and goes no further: the focus stays on the button, and what holds the button (a
 * dialog, the drawer of a phone) stays open.
 */
export function GaiaInfoButton({
  children,
  label = "Informations",
  placement = "bottom start",
  className,
}: {
  children: ReactNode;
  label?: string;
  placement?: PopoverProps["placement"];
  className?: string;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusFrame = useRef<number | null>(null);
  const theme = useScreenTheme();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);

  function cancelClose() {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function scheduleHoverLeave() {
    cancelClose();
    closeTimer.current = setTimeout(() => setHovered(false), 150);
  }

  function cancelFocusOpen() {
    if (focusFrame.current !== null) {
      cancelAnimationFrame(focusFrame.current);
      focusFrame.current = null;
    }
  }

  // The keyboard reaches a button under the bottom of the window: the browser scrolls the page to it, and a page
  // that scrolls closes the overlay. So the focus opens the overlay at the next frame, once the page has told
  // that it scrolled.
  function followFocus(isFocused: boolean) {
    cancelFocusOpen();
    if (!isFocused) {
      setFocused(false);
      return;
    }
    focusFrame.current = requestAnimationFrame(() => {
      focusFrame.current = null;
      setFocused(true);
    });
  }

  function close() {
    cancelClose();
    cancelFocusOpen();
    setPinned(false);
    setHovered(false);
    setFocused(false);
  }

  useEffect(() => () => {
    cancelClose();
    cancelFocusOpen();
  }, []);

  const isOpen = hovered || focused || pinned;

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        className={`gaia-button gaia-icon-button gaia-info-button${className ? ` ${className}` : ""}`}
        aria-label={label}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onHoverChange={(isHovered) => {
          if (isHovered) {
            cancelClose();
            setHovered(true);
          } else {
            scheduleHoverLeave();
          }
        }}
        onFocusChange={followFocus}
        onKeyDown={(event) => {
          // Any other key is not the button's: a table moves its focus with the arrows, a dialog closes on Escape.
          if (event.key === "Escape" && isOpen) {
            event.preventDefault();
            close();
          } else {
            event.continuePropagation();
          }
        }}
        onPress={() => {
          if (pinned) {
            close();
          } else {
            cancelClose();
            setPinned(true);
          }
        }}
      >
        <Pictogram name="info" />
      </Button>
      <Popover
        triggerRef={triggerRef}
        isOpen={isOpen}
        isNonModal
        offset={6}
        placement={placement}
        className="gaia-info-popover"
        style={theme}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <div
          className="gaia-info-popover-content"
          role="note"
          onMouseEnter={() => {
            cancelClose();
            setHovered(true);
          }}
          onMouseLeave={scheduleHoverLeave}
        >
          {children}
        </div>
      </Popover>
    </>
  );
}
