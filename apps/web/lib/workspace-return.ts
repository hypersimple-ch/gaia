"use client";

import { createReturnTrail } from "@gaia/ui";
import { useEffect } from "react";
import type { UnsavedText } from "./return-rule";

// Where one was (#335), kept by the tab of the browser: each tab its own, until it closes, across the whole
// pages of the application (the chat, the Administration, the Réglages). The console keeps its own.
export const workspaceTrail = createReturnTrail("gaia-app-return");

/** The address shown, as the trail keeps it and as lib/return-rule reads it. */
export const currentAddress = () => window.location.pathname + window.location.search;

// What is typed and not saved in a page the sidebar does not hold (the Administration): the page says it here,
// and the sidebar reads it when its command is pressed again.
const typed = new Set<keyof UnsavedText>();

/** A page says that a text typed in it is not saved, for as long as it is so. */
export function useUnsavedText(what: keyof UnsavedText, unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    typed.add(what);
    return () => { typed.delete(what); };
  }, [what, unsaved]);
}

/** What is typed and not saved on the page, as its parts said it. */
export function unsavedText(): UnsavedText {
  return { message: typed.has("message"), creditLimit: typed.has("creditLimit"), invitation: typed.has("invitation") };
}
