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
      <ActionToast title={failed ? "Déconnexion non confirmée" : undefined}
        description="Réessayez dans un instant." error />
      <SubmitButton fullWidth pending={pending} label="Se déconnecter" pendingLabel="Déconnexion…" />
    </form>
  );
}
