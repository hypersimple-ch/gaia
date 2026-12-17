"use client";

import { FieldError, Input, TextArea } from "react-aria-components";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { TextField } from "./field-error";

/** How a title field closed: by Enter or Escape (the screen puts the focus back), or by leaving it (it stays where it went). */
export type GaiaTitleFieldClose = "keyboard" | "leave";

/**
 * A title renamed where it is shown, without buttons (DESIGN.md, sidebar-item-field and title-field): Enter
 * saves, Escape cancels, leaving the field saves. An empty or unchanged title asks nothing and keeps the title
 * before. A line break never enters a title: it becomes a space. While the title is saved, the field stays in
 * place, read-only; refused, it stays open with what was typed and the message under it, until it is typed
 * again, saved again or cancelled.
 *
 * `multiline` wraps the text as the title it replaces, the field growing with it (a row of a sidebar); without
 * it, the field holds one line (a title of a header). `onSave` rejects when the title is refused.
 */
export function GaiaTitleField({ title, label, errorMessage, onSave, onClose, multiline = false, maxLength = 160 }: {
  title: string;
  label: string;
  errorMessage: string;
  onSave: (title: string) => Promise<void>;
  onClose: (how: GaiaTitleFieldClose) => void;
  multiline?: boolean;
  maxLength?: number;
}) {
  const [text, setText] = useState(title);
  const [pending, setPending] = useState(false);
  const [refused, setRefused] = useState(false);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const busy = useRef(false);
  const closed = useRef(false);
  useEffect(() => {
    // Mounted again, as React's strict mode does in development: the field is open.
    closed.current = false;
    field.current?.focus();
    field.current?.select();
    return () => { closed.current = true; };
  }, []);

  function close(how: GaiaTitleFieldClose) {
    if (closed.current) return;
    closed.current = true;
    onClose(how);
  }
  async function save(how: GaiaTitleFieldClose) {
    if (busy.current || closed.current) return;
    const next = text.trim();
    if (!next || next === title.trim()) return close(how);
    busy.current = true;
    setPending(true);
    setRefused(false);
    try {
      await onSave(next);
      // The focus goes back only from a field that still has it: left while it was saved, it stays where it went.
      close(how === "keyboard" && document.activeElement !== field.current ? "leave" : how);
    } catch {
      if (!closed.current) setRefused(true);
    } finally {
      busy.current = false;
      if (!closed.current) setPending(false);
    }
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      void save("keyboard");
    } else if (event.key === "Escape") {
      // Escape belongs to the field: what holds it (the drawer of a phone) stays open.
      event.preventDefault();
      event.stopPropagation();
      if (!busy.current) close("keyboard");
    }
  }
  const control = { ref: field, className: "gaia-title-field-input", maxLength, onKeyDown, onBlur: () => void save("leave") };
  return (
    <TextField
      className="gaia-title-field"
      data-multiline={multiline || undefined}
      aria-label={label}
      value={text}
      onChange={(value) => { setText(value.replace(/\r\n?|\n/g, " ").slice(0, maxLength)); setRefused(false); }}
      isReadOnly={pending}
      isInvalid={refused}
      validationBehavior="aria"
    >
      {multiline
        // The hidden copy of the text sizes the grid cell the text area fills: the field grows with its text in
        // every browser, not only those that size a field to its content.
        ? <div className="gaia-title-field-control" data-value={`${text} `}><TextArea {...control} rows={1} /></div>
        : <Input {...control} />}
      <FieldError className="gaia-title-field-error"><span role="alert">{errorMessage}</span></FieldError>
    </TextField>
  );
}
