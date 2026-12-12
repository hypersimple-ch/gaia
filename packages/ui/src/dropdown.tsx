"use client";

import { Button, Menu, MenuItem, MenuTrigger, Popover, Separator } from "react-aria-components";
import { Fragment, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { restoreTriggerFocus } from "./modal";
import { useScreenTheme } from "./screen-theme";

export type GaiaDropdownItem<Command extends string> =
  | { label: string; href: string; command?: never; destructive?: boolean }
  | { label: string; command: Command; href?: never; destructive?: boolean };

export function GaiaDropdown<Command extends string>({ label, trigger, triggerClassName, items, onCommand }: {
  label: string;
  trigger: ReactNode;
  triggerClassName?: string;
  items: readonly GaiaDropdownItem<Command>[];
  onCommand: (command: Command, returnFocus: () => void) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const theme = useScreenTheme();
  const [open, setOpen] = useState(false);
  // What deletes or cuts off comes last, after a line when other entries precede it (DESIGN.md, menus).
  const ordered = [...items.filter(item => !item.destructive), ...items.filter(item => item.destructive)];

  function runCommand(command: Command) {
    const button = triggerRef.current;
    // A command can open another overlay. Unmount this one before handing off focus.
    flushSync(() => setOpen(false));
    button?.focus({ preventScroll: true });
    onCommand(command, () => {
      if (button?.isConnected && !button.ownerDocument.hidden) button.focus({ preventScroll: true });
      restoreTriggerFocus(button);
    });
  }

  return (
    <MenuTrigger isOpen={open} onOpenChange={next => {
      setOpen(next);
      if (!next) restoreTriggerFocus(triggerRef.current);
    }}>
      <Button ref={triggerRef} className={triggerClassName ? `${triggerClassName} gaia-dropdown-trigger` : "gaia-dropdown-trigger"} aria-label={label}
        onFocus={event => event.stopPropagation()}>{trigger}</Button>
      <Popover placement="bottom end" offset={4} className="gaia-dropdown" style={theme}>
        <Menu className="gaia-dropdown-menu">
          {ordered.map(({ command, href, label, destructive }, index) => {
            const firstDestructive = Boolean(destructive) && index > 0 && !ordered[index - 1].destructive;
            return (
              <Fragment key={command ?? href}>
                {firstDestructive && <Separator className="gaia-dropdown-separator" />}
                {command === undefined ? (
                  <MenuItem id={href} href={href} className="gaia-dropdown-item" data-destructive={destructive || undefined}>{label}</MenuItem>
                ) : (
                  <MenuItem id={command} className="gaia-dropdown-item" data-destructive={destructive || undefined} onAction={() => runCommand(command)}>
                    {label}
                  </MenuItem>
                )}
              </Fragment>
            );
          })}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
