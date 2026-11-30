"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gaia/provisioning/password";
import { ActionToast, Notice, PasswordField, ReadOnlyEmail, SubmitButton } from "@gaia/ui";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { postAuth } from "../../../lib/auth";

const invitationPath = "/api/invitations/accept";
const previewPath = "/api/invitations/preview";
const unavailableMessage = "L’activation est momentanément indisponible. Réessayez dans un instant.";
const passwordLength = `Utilisez entre ${PASSWORD_MIN_LENGTH} et ${PASSWORD_MAX_LENGTH} caractères.`;

function subscribeToFragment(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function invitationToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get("token");
}

function InvalidInvitation() {
  return (
    <>
      <Notice error>Ce lien d’invitation est incomplet ou n’est plus valable. Demandez un nouveau lien à la personne qui vous a invité.</Notice>
      <a href="/connexion">Retour à la connexion</a>
    </>
  );
}

export function InvitationForm() {
  const token = useSyncExternalStore(subscribeToFragment, invitationToken, () => undefined);
  if (token === undefined) return <p className="secondary" role="status">Lecture du lien d’invitation…</p>;
  if (!token) return <InvalidInvitation />;
  return <InvitationAttempt key={token} token={token} />;
}

type Preview = { status: "ready"; email: string } | { status: "invalid" | "unavailable" };

function InvitationAttempt({ token }: { token: string }) {
  const [preview, setPreview] = useState<Preview>();
  const [pending, setPending] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState<{ field: string; message: string }>();

  useEffect(() => {
    const controller = new AbortController();
    async function verify() {
      try {
        const response = await postAuth(previewPath, { token }, controller.signal);
        if (response.ok) {
          const { email } = await response.json() as { email: string };
          setPreview({ status: "ready", email });
        } else {
          setPreview({ status: response.status === 404 ? "invalid" : "unavailable" });
        }
      } catch {
        if (!controller.signal.aborted) setPreview({ status: "unavailable" });
      }
    }
    void verify();
    return () => controller.abort();
  }, [token]);

  if (!preview) return <p className="secondary" role="status">Vérification du lien d’invitation…</p>;
  if (rejected || preview.status === "invalid") return <InvalidInvitation />;
  if (preview.status !== "ready") return <Notice error>{unavailableMessage}</Notice>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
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
      if (response.status === 404) setRejected(true);
      else if (response.status === 400) setError("La demande a été refusée. Vérifiez votre lien et votre mot de passe.");
      else setError(unavailableMessage);
    } catch {
      setError(unavailableMessage);
    }
    setPending(false);
  }

  return (
    <form className="gaia-form" action={invitationPath} method="post" noValidate onSubmit={submit}>
      <ActionToast message={error} error />
      <ReadOnlyEmail email={preview.email} />
      <PasswordField
        name="password"
        label="Choisissez un mot de passe"
        autoComplete="new-password"
        enterKeyHint="next"
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        description={passwordLength}
        error={fieldError?.field === "password" ? fieldError.message : undefined}
        pending={pending}
        onChange={() => setFieldError(current => current?.field === "password" ? undefined : current)}
      />
      <PasswordField
        name="confirmation"
        label="Répétez-le"
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        error={fieldError?.field === "confirmation" ? fieldError.message : undefined}
        pending={pending}
        onChange={() => setFieldError(current => current?.field === "confirmation" ? undefined : current)}
      />
      <SubmitButton pending={pending} label="Créer mon accès" pendingLabel="Activation…" />
    </form>
  );
}
