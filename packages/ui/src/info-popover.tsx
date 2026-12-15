"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, type PopoverProps } from "react-aria-components";
import { Popover } from "./hidden-close";
import { Pictogram } from "./notice";
import { useScreenTheme } from "./screen-theme";

/** Discreet info icon button that reveals explanatory copy in a floating overlay on hover, focus, or press. */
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

  useEffect(() => cancelClose, []);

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
        onFocusChange={(isFocused) => setFocused(isFocused)}
        onPress={() => {
          cancelClose();
          if (pinned) {
            setPinned(false);
            setHovered(false);
            setFocused(false);
          } else {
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
          if (!next) {
            cancelClose();
            setPinned(false);
            setHovered(false);
            setFocused(false);
          }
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
