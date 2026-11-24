"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gaia/provisioning/password";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { Notice, PasswordField, postAuth, SubmitButton } from "../auth-controls";

const invitationPath = "/api/invitations/accept";
const passwordLength = `Utilisez entre ${PASSWORD_MIN_LENGTH} et ${PASSWORD_MAX_LENGTH} caractères.`;

function subscribeToFragment(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function invitationToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get("token");
}

export function InvitationForm() {
  const token = useSyncExternalStore(subscribeToFragment, invitationToken, () => undefined);
  const [pending, setPending] = useState(false);
  const [rejectedToken, setRejectedToken] = useState<string>();
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState<{ field: string; message: string }>();

  if (token === undefined) {
    return <p className="secondary" role="status">Lecture du lien d’invitation…</p>;
  }
  if (!token || token === rejectedToken) {
    return (
      <>
        <Notice error>Ce lien d’invitation est incomplet ou n’est plus valable. Demandez un nouveau lien à la personne qui vous a invité.</Notice>
        <a href="/connexion">Retour à la connexion</a>
      </>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !token) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("password"));
    const confirmation = String(data.get("confirmation"));
    setError("");
    setFieldError(undefined);
    let issue: typeof fieldError;
    if (password.length < PASSWORD_MIN_LENGTH) {
      issue = { field: "password", message: `Mot de passe trop court : saisissez au moins ${PASSWORD_MIN_LENGTH} caractères.` };
    } else if (password.length > PASSWORD_MAX_LENGTH) {
      issue = { field: "password", message: `Mot de passe trop long : utilisez au maximum ${PASSWORD_MAX_LENGTH} caractères.` };
    } else if (!confirmation) {
      issue = { field: "confirmation", message: "Confirmez votre mot de passe." };
    } else if (password !== confirmation) {
      issue = { field: "confirmation", message: "Les deux mots de passe ne correspondent pas." };
    }
    if (issue) {
      setFieldError(issue);
      (form.elements.namedItem(issue.field) as HTMLInputElement).focus();
      return;
    }

    setPending(true);
    try {
      const response = await postAuth(invitationPath, { token, password });
      if (response.ok) {
        window.location.replace("/connexion?invitation=acceptee");
        return;
      }
      if (response.status === 404) setRejectedToken(token);
      else if (response.status === 400) setError("La demande a été refusée. Vérifiez votre lien et votre mot de passe.");
      else setError("L’activation est momentanément indisponible. Réessayez dans un instant.");
    } catch {
      setError("L’activation est momentanément indisponible. Réessayez dans un instant.");
    }
    setPending(false);
  }

  return (
    <form className="tenant-form" action={invitationPath} method="post" noValidate onSubmit={submit}>
      {error && <Notice error>{error}</Notice>}
      <PasswordField
        name="password"
        label="Mot de passe"
        autoComplete="new-password"
        description={passwordLength}
        error={fieldError?.field === "password" ? fieldError.message : undefined}
        pending={pending}
        onChange={() => { setFieldError(undefined); setError(""); }}
      />
      <PasswordField
        name="confirmation"
        label="Confirmer le mot de passe"
        autoComplete="new-password"
        error={fieldError?.field === "confirmation" ? fieldError.message : undefined}
        pending={pending}
        onChange={() => { setFieldError(undefined); setError(""); }}
      />
      <SubmitButton pending={pending} label="Activer mon accès" pendingLabel="Activation…" />
    </form>
  );
}
