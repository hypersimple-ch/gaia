"use client";

import { ActionToast, SubmitButton } from "@gaia/ui";
import { useState, type FormEvent } from "react";
import { authClient } from "../../lib/auth-client";

export function SignOutForm() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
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
    setFailed(true);
    setPending(false);
  }

  return (
    // No action: a click before hydration must not POST a form body Better Auth rejects.
    <form className="gaia-form" method="post" onSubmit={submit}>
      <ActionToast message={failed ? "La déconnexion n’a pas pu être confirmée. Réessayez dans un instant." : undefined} error />
      <SubmitButton pending={pending} label="Se déconnecter" pendingLabel="Déconnexion…" />
    </form>
  );
}
