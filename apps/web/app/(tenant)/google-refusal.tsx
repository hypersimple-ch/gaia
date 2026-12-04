"use client";

import { ActionToast } from "@gaia/ui";
import { useSyncExternalStore } from "react";

// The callback reports its refusal through the URL. The toast reads that URL, so closing it
// and starting another attempt (clearGoogleRefusal) share one state.
const listeners = new Set<() => void>();
const refused = () => new URLSearchParams(window.location.search).get("google") === "refused";

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function clearGoogleRefusal() {
  if (!refused()) return;
  const url = new URL(window.location.href);
  url.searchParams.delete("google");
  window.history.replaceState(window.history.state, "", url);
  for (const listener of listeners) listener();
}

export function GoogleRefusal({ description }: { description: string }) {
  const visible = useSyncExternalStore(subscribe, refused, () => true);
  if (!visible) return null;
  return (
    <ActionToast title="Connexion Google refusée" description={description} error onDismiss={clearGoogleRefusal} />
  );
}
