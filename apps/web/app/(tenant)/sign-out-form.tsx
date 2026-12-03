"use client";

import { ActionToast, SubmitButton } from "@gaia/ui";
import { useState, type FormEvent } from "react";
import { postAuth } from "../../lib/auth";

const signOutPath = "/api/auth/sign-out";

export function SignOutForm() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await postAuth(signOutPath);
      if (response.ok || response.status === 401) {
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
    <form className="gaia-form" action={signOutPath} method="post" onSubmit={submit}>
      <ActionToast title={failed ? "Déconnexion non confirmée" : undefined}
        description="Réessayez dans un instant." error />
      <SubmitButton pending={pending} label="Se déconnecter" pendingLabel="Déconnexion…" />
    </form>
  );
}
