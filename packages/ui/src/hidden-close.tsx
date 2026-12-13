"use client";

import { Popover as AriaPopover, type PopoverProps } from "react-aria-components";

/**
 * React Aria puts, at the edges of each dialog and popover, a visually hidden button that closes it: screen
 * readers on a phone have no Escape key. It names it in the browser's language (« Dismiss », « Rejeter ») and
 * takes no name for it. Given as the ref of the dialog or the popover, this names it « Fermer » and marks it for
 * its entry in DESIGN.md (button-close-hidden), again each time React Aria puts it back: a dialog takes it away
 * while an action waits.
 */
export function nameHiddenCloseButtons(overlay: HTMLElement | null) {
  if (!overlay) return;
  const name = () => {
    for (const button of overlay.querySelectorAll(':scope > div > button[tabindex="-1"]:only-child')) {
      button.setAttribute("aria-label", "Fermer");
      button.classList.add("gaia-hidden-close");
    }
  };
  name();
  new MutationObserver(name).observe(overlay, { childList: true });
}

/** React Aria's Popover, whose hidden buttons that close it are named « Fermer ». */
export function Popover(props: PopoverProps) {
  return <AriaPopover {...props} ref={nameHiddenCloseButtons} />;
}
