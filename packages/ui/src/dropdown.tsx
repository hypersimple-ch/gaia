"use client";

import { Button, Menu, MenuItem, MenuTrigger, Popover, TableStateContext } from "react-aria-components";
import { useContext, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { restoreTriggerFocus } from "./modal";
import { useScreenTheme } from "./screen-theme";

export type GaiaDropdownItem<Command extends string> =
  | { label: string; href: string; command?: never }
  | { label: string; command: Command; href?: never };

export function GaiaDropdown<Command extends string>({ label, trigger, triggerClassName, items, onCommand }: {
  label: string;
  trigger: ReactNode;
  triggerClassName?: string;
  items: readonly GaiaDropdownItem<Command>[];
  onCommand: (command: Command, returnFocus: () => void) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const theme = useScreenTheme();
  const table = useContext(TableStateContext);
  const [open, setOpen] = useState(false);

  function runCommand(command: Command) {
    const button = triggerRef.current;
    // A command can open another overlay. Unmount this one before handing off focus.
    flushSync(() => setOpen(false));
    button?.focus({ preventScroll: true });
    onCommand(command, () => restoreTriggerFocus(button));
  }

  return (
    <MenuTrigger isOpen={open} onOpenChange={next => {
      setOpen(next);
      if (!next) restoreTriggerFocus(triggerRef.current);
    }}>
      <Button ref={triggerRef} className={triggerClassName} aria-label={label}
        onFocus={event => {
          event.stopPropagation();
          // In a grid cell, let the menu button handle Up/Down instead of moving rows.
          table?.setKeyboardNavigationDisabled(true);
        }}
        onBlur={() => table?.setKeyboardNavigationDisabled(false)}>{trigger}</Button>
      <Popover placement="bottom end" offset={4} className="gaia-dropdown" style={theme}>
        <Menu className="gaia-dropdown-menu">
          {items.map(({ command, href, label }) => command === undefined ? (
            <MenuItem id={href} key={href} href={href} className="gaia-dropdown-item">{label}</MenuItem>
          ) : (
            <MenuItem id={command} key={command} className="gaia-dropdown-item" onAction={() => runCommand(command)}>
              {label}
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
