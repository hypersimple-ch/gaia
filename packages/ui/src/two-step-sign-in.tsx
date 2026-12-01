"use client";

import { useState, type FormEvent } from "react";
import { EmailField, PasswordField, ReadOnlyEmail, SubmitButton } from "./controls";
import { ActionToast } from "./action-toast";

export function TwoStepSignIn({ action, emailInputType, parseEmail, submitCredentials }: {
  action: string;
  emailInputType?: "email" | "text";
  parseEmail: (value: string) => string | undefined;
  submitCredentials: (credentials: { email: string; password: string }) => Promise<string | undefined>;
}) {
  const [email, setEmail] = useState("");
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [passwordStep, setPasswordStep] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function continueToPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = parseEmail(String(new FormData(form).get("email") ?? ""));
    if (parsed === undefined) {
      setEmailInvalid(true);
      (form.elements.namedItem("email") as HTMLInputElement).focus();
      return;
    }
    setEmailInvalid(false);
    setEmail(parsed);
    setPasswordStep(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    const message = await submitCredentials({ email, password: String(values.get("password") ?? "") });
    if (message !== undefined) {
      setError(message);
      setPending(false);
    }
  }

  if (!passwordStep) {
    return (
      <form key="email" className="gaia-form gaia-email-form" method="post" noValidate onSubmit={continueToPassword}>
        <EmailField
          type={emailInputType}
          defaultValue={email}
          autoFocus={Boolean(email)}
          placeholder="nom@entreprise.ch"
          invalid={emailInvalid}
          onChange={(value) => {
            if (emailInvalid && parseEmail(value) !== undefined) setEmailInvalid(false);
          }}
        />
        <SubmitButton label="Continuer" />
      </form>
    );
  }

  return (
    <form key="password" className="gaia-form" action={action} method="post" onSubmit={submit}>
      <ActionToast message={error} error />
      <ReadOnlyEmail type={emailInputType} email={email} pending={pending} onModify={() => {
        setError("");
        setPasswordStep(false);
      }} />
      <PasswordField
        name="password"
        label="Mot de passe"
        autoComplete="current-password"
        autoFocus
        pending={pending}
      />
      <SubmitButton pending={pending} label="Se connecter" pendingLabel="Connexion…" />
    </form>
  );
}
