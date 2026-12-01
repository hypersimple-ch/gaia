"use client";

import { Dropdown } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { restoreTriggerFocus } from "./modal";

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
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  function runCommand(command: Command) {
    const button = triggerRef.current;
    // A command can open another overlay. Unmount this one before handing off focus.
    flushSync(() => setOpen(false));
    button?.focus({ preventScroll: true });
    onCommand(command, () => restoreTriggerFocus(button));
  }

  useEffect(() => {
    if (!open) return;
    function restoreOnEscape(event: KeyboardEvent) {
      const button = triggerRef.current;
      if (event.key !== "Escape" || !(event.target instanceof Node)
        || !(button?.contains(event.target) || menuRef.current?.contains(event.target))) return;
      event.preventDefault();
      event.stopPropagation();
      flushSync(() => setOpen(false));
      restoreTriggerFocus(button);
    }
    window.addEventListener("keydown", restoreOnEscape, true);
    return () => window.removeEventListener("keydown", restoreOnEscape, true);
  }, [open]);

  return (
    <Dropdown isOpen={open} onOpenChange={setOpen}>
      <Dropdown.Trigger ref={triggerRef} className={triggerClassName} aria-label={label}
        onFocus={event => event.stopPropagation()}>{trigger}</Dropdown.Trigger>
      <Dropdown.Popover placement="bottom end" offset={4} className="gaia-dropdown" shouldSkipAnimation>
        <Dropdown.Menu ref={menuRef}>
          {items.map(({ command, href, label }) => command === undefined ? (
            <Dropdown.Item key={href} href={href} className="gaia-dropdown-item">{label}</Dropdown.Item>
          ) : (
            <Dropdown.Item key={command} className="gaia-dropdown-item" onAction={() => runCommand(command)}>
              {label}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
