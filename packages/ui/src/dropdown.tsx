"use client";

import { Dropdown } from "@heroui/react";
import { useEffect, useRef, useState, type ComponentPropsWithRef, type ReactNode } from "react";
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
  const [open, setOpen] = useState(false);

  function runCommand(command: Command) {
    // A command can open another overlay. Unmount this one before handing off focus.
    flushSync(() => setOpen(false));
    triggerRef.current?.focus({ preventScroll: true });
    onCommand(command, () => restoreTriggerFocus(triggerRef.current));
  }

  useEffect(() => {
    if (!open) return;
    function restoreOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !(event.target instanceof Element) || !event.target.closest('[role="menu"]')) return;
      event.preventDefault();
      event.stopPropagation();
      flushSync(() => setOpen(false));
      restoreTriggerFocus(triggerRef.current);
    }
    window.addEventListener("keydown", restoreOnEscape, true);
    return () => window.removeEventListener("keydown", restoreOnEscape, true);
  }, [open]);

  return (
    <Dropdown isOpen={open} onOpenChange={setOpen}>
      <Dropdown.Trigger ref={triggerRef} className={triggerClassName} aria-label={label}>{trigger}</Dropdown.Trigger>
      <Dropdown.Popover placement="bottom end" offset={4} className="gaia-dropdown" shouldSkipAnimation>
        <Dropdown.Menu>
          {items.map(({ command, href, label }) => command === undefined ? (
            <Dropdown.Item key={href} href={href} className="gaia-dropdown-item">{label}</Dropdown.Item>
          ) : (
            <Dropdown.Item key={command} className="gaia-dropdown-item" onAction={() => runCommand(command)}
              render={(props) => <button {...props as ComponentPropsWithRef<"button">} type="button" />}
            >
              {label}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
