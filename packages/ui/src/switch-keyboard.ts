export type SwitchEnterTarget = {
  tagName?: string;
  type?: string;
  click?: () => void;
};

export type SwitchEnterKeyEvent = {
  key: string;
  repeat?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  target: unknown;
  preventDefault(): void;
};

/**
 * Allows `Enter` (in addition to `Space`) to toggle a `GaiaSwitch` checkbox input
 * when not locked (`isPending`, `isReadOnly`, or `isDisabled`), while preventing
 * accidental form submission.
 */
export function handleSwitchEnterKey(event: SwitchEnterKeyEvent, locked: boolean): boolean {
  if (event.key !== "Enter" || event.repeat || event.altKey || event.ctrlKey || event.metaKey) {
    return false;
  }
  const target = event.target as SwitchEnterTarget | null;
  if (
    !target ||
    typeof target !== "object" ||
    target.tagName?.toUpperCase() !== "INPUT" ||
    target.type !== "checkbox" ||
    typeof target.click !== "function"
  ) {
    return false;
  }
  event.preventDefault();
  if (locked) return false;
  target.click();
  return true;
}
