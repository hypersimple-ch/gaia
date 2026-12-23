"use client";

import { TooltipTrigger as AriaTooltipTrigger, type TooltipTriggerComponentProps } from "react-aria-components";

/**
 * React Aria's TooltipTrigger, with the delay of DESIGN.md: the tooltip of a command shows 0,3 s after the mouse
 * is on it, everywhere (React Aria alone waits 1,5 s). The delay is written here only: a command gives none, and
 * the next tooltip cannot forget it. The rest is React Aria's: at once with the focus of the keyboard and from a
 * command to the next one, never at a touch.
 */
export function TooltipTrigger(props: Omit<TooltipTriggerComponentProps, "delay">) {
  return <AriaTooltipTrigger {...props} delay={300} />;
}
