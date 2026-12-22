"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gaia/provisioning/password";
import { ActionToast, Notice, PasswordField, ReadOnlyEmail, SubmitButton } from "@gaia/ui";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { postAuth } from "../../../lib/auth";
import { GoogleLoginButton } from "../google-login-button";
import { clearGoogleRefusal } from "../google-refusal";

const invitationPath = "/api/invitations/accept";
const previewPath = "/api/invitations/preview";
const unavailableMessage = "L’activation est momentanément indisponible. Réessayez dans un instant.";
const unavailableFeedback = {
  title: "Activation momentanément indisponible",
  description: "Réessayez dans un instant.",
};
const passwordLength = `Utilisez entre ${PASSWORD_MIN_LENGTH} et ${PASSWORD_MAX_LENGTH} caractères.`;
const passwordErrors = {
  short: `Minimum\u00a0: ${PASSWORD_MIN_LENGTH} caractères.`,
  long: `Maximum\u00a0: ${PASSWORD_MAX_LENGTH} caractères.`,
};
const confirmationErrors = {
  missing: "Confirmez votre mot de passe.",
  mismatch: "Mots de passe différents.",
};

function subscribeToFragment(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function invitationToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get("token");
}

// The invitation fragment is never sent in a redirect. Retain it only across
// the OAuth round trip in this tab, and only for the lifetime of an attempt.
const retryKey = "gaia-invitation-google-retry";
function rememberRetry(token: string) {
  try {
    window.sessionStorage.setItem(retryKey, JSON.stringify({ token, expiresAt: Date.now() + 600_000 }));
  } catch { /* A browser that blocks storage can reopen the original link. */ }
}

function forgetRetry() {
  try { window.sessionStorage.removeItem(retryKey); } catch { /* Storage unavailable. */ }
}

function invitationRetryToken(): string | null {
  try {
    const retry = JSON.parse(window.sessionStorage.getItem(retryKey) ?? "null");
    if (retry && typeof retry.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(retry.token)
      && typeof retry.expiresAt === "number" && retry.expiresAt > Date.now()) return retry.token;
  } catch { /* Invalid or unavailable storage. */ }
  forgetRetry();
  return null;
}

function InvalidInvitation() {
  return (
    <>
      <Notice error>Ce lien d’invitation est incomplet ou n’est plus valable. Demandez un nouveau lien à la personne qui vous a invité.</Notice>
      <a href="/connexion">Retour à la connexion</a>
    </>
  );
}

export function InvitationForm({ googleEnabled, googleRefused }: { googleEnabled: boolean; googleRefused: boolean }) {
  const fragmentToken = useSyncExternalStore(subscribeToFragment, invitationToken, () => undefined);
  const [recover] = useState(googleRefused);
  const [retry, setRetry] = useState<string | null>();
  useEffect(() => {
    if (fragmentToken) {
      forgetRetry();
      setRetry(null);
    } else if (fragmentToken === null) {
      setRetry(recover ? invitationRetryToken() : null);
      if (!recover) forgetRetry();
    }
  }, [fragmentToken, recover]);
  const token = fragmentToken || retry;
  if (token === undefined) return <p className="secondary" role="status">Lecture du lien d’invitation…</p>;
  if (!token) return <InvalidInvitation />;
  return <InvitationAttempt key={token} token={token} googleEnabled={googleEnabled} />;
}

type Preview = { status: "ready"; email: string } | { status: "invalid" | "unavailable" };

type ConfirmationIssue = { field: "confirmation"; kind: "missing" | "mismatch"; message: string };
type FieldIssue = { field: "password"; message: string } | ConfirmationIssue;

function validateConfirmation(password: string, confirmation: string): ConfirmationIssue | undefined {
  if (!confirmation) return { field: "confirmation", kind: "missing", message: confirmationErrors.missing };
  if (password !== confirmation) {
    return { field: "confirmation", kind: "mismatch", message: confirmationErrors.mismatch };
  }
}

function validateFields(password: string, confirmation: string): FieldIssue | undefined {
  if (password.length < PASSWORD_MIN_LENGTH) return { field: "password", message: passwordErrors.short };
  if (password.length > PASSWORD_MAX_LENGTH) return { field: "password", message: passwordErrors.long };
  return validateConfirmation(password, confirmation);
}

function InvitationAttempt({ token, googleEnabled }: { token: string; googleEnabled: boolean }) {
  const [preview, setPreview] = useState<Preview>();
  const [pending, setPending] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [error, setError] = useState<{ title: string; description: string }>();
  const [fieldError, setFieldError] = useState<FieldIssue>();

  useEffect(() => {
    const controller = new AbortController();
    async function verify() {
      try {
        const response = await postAuth(previewPath, { token }, controller.signal);
        if (response.ok) {
          const { email } = await response.json() as { email: string };
          setPreview({ status: "ready", email });
        } else {
          if (response.status === 404) forgetRetry();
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

  function revalidate(event: FormEvent<HTMLFormElement>) {
    if (!fieldError || !(event.target instanceof HTMLInputElement)) return;
    if (event.target.name !== "password" && event.target.name !== "confirmation") return;
    const fields = event.currentTarget.elements;
    const password = (fields.namedItem("password") as HTMLInputElement).value;
    const confirmation = (fields.namedItem("confirmation") as HTMLInputElement).value;
    setFieldError(validateFields(password, confirmation));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("password"));
    const confirmation = String(data.get("confirmation"));
    clearGoogleRefusal();
    setError(undefined);
    setFieldError(undefined);
    const issue = validateFields(password, confirmation);
    if (issue) {
      setFieldError(issue);
      (form.elements.namedItem(issue.field) as HTMLInputElement).focus();
      return;
    }

    setPending(true);
    try {
      const response = await postAuth(invitationPath, { token, password });
      if (response.ok) {
        forgetRetry();
        window.location.replace("/connexion?invitation=acceptee");
        return;
      }
      if (response.status === 404) {
        forgetRetry();
        setRejected(true);
      }
      else if (response.status === 400) setError({
        title: "Demande refusée",
        description: "Vérifiez votre lien et votre mot de passe.",
      });
      else setError(unavailableFeedback);
    } catch {
      setError(unavailableFeedback);
    }
    setPending(false);
  }

  return (
    <>
    <form className="gaia-form gaia-invitation-form" action={invitationPath} method="post" noValidate onSubmit={submit} onChange={revalidate}>
      <ActionToast {...error} error />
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
      />
      <PasswordField
        name="confirmation"
        label="Répétez-le"
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        error={fieldError?.field === "confirmation" ? fieldError.message : undefined}
        pending={pending}
      />
      <SubmitButton size="lg" fullWidth pending={pending} label="Créer mon accès" pendingLabel="Activation…" />
    </form>
    {googleEnabled && <GoogleLoginButton token={token} beforeRedirect={() => rememberRetry(token)} onInvalid={() => {
      forgetRetry();
      setRejected(true);
    }} />}
    </>
  );
}
