"use client";

import { Popover as AriaPopover, type PopoverProps } from "react-aria-components";

/**
 * React Aria puts, at the edges of each dialog and popover, a visually hidden button that closes it: screen
 * readers on a phone have no Escape key. It names it in the browser's language (« Dismiss », « Rejeter ») and
 * takes no name for it. Given as the ref of the dialog or the popover, this names it « Fermer » and marks it for
 * its entry in DESIGN.md (button-close-hidden), again each time React Aria puts it back: a dialog takes it away
 * while an action waits.
 */
export function nameHiddenCloseButtons(overlay: HTMLElement | null): (() => void) | undefined {
  if (!overlay) return undefined;
  const name = () => {
    for (const button of overlay.querySelectorAll(':scope > div > button[tabindex="-1"]:only-child')) {
      button.setAttribute("aria-label", "Fermer");
      button.classList.add("gaia-hidden-close");
    }
  };
  name();
  const observer = new MutationObserver(name);
  observer.observe(overlay, { childList: true });
  return () => observer.disconnect();
}

/**
 * React Aria's Popover, whose hidden buttons that close it are named « Fermer ». It marks what it opens (a menu,
 * a list, an explanation behind ⓘ) for its entry of DESIGN.md, written once in styles.css: an application
 * writes none, and the next menu has it.
 */
export function Popover(props: PopoverProps) {
  return <AriaPopover {...props} data-gaia-popover="" ref={nameHiddenCloseButtons} />;
}
