"use client";

import { useRef, useState } from "react";
import { authClient } from "../../lib/auth-client";

/**
 * Signing out, asked from the menu of the account (#345). What was asked is kept here, out of the menu: closing
 * the menu while the espace answers cancels nothing, and a refusal is still said. While it waits (`pending`) a
 * second press asks nothing more; once the session is closed, the sign-in screen replaces the page. When the
 * espace did not confirm (`failed`), the workspace stays, and « Se déconnecter » answers again.
 */
export function useSignOut() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const asked = useRef(false);

  async function ask() {
    if (asked.current) return;
    asked.current = true;
    setPending(true);
    setFailed(false);
    try {
      const { error } = await authClient.signOut();
      if (!error || error.status === 401) {
        window.location.replace("/connexion");
        return;
      }
    } catch {
      // Leave the workspace visible if the backend did not confirm sign-out.
    }
    asked.current = false;
    setFailed(true);
    setPending(false);
  }

  return { pending, failed, ask, dismiss: () => setFailed(false) };
}
