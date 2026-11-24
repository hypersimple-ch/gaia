"use client";

import { useState, type FormEvent } from "react";
import { Notice, postAuth, SubmitButton } from "./auth-controls";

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
    <form className="tenant-form" action={signOutPath} method="post" onSubmit={submit}>
      {failed && <Notice error>La déconnexion n’a pas pu être confirmée. Réessayez dans un instant.</Notice>}
      <SubmitButton pending={pending} label="Se déconnecter" pendingLabel="Déconnexion…" />
    </form>
  );
}
