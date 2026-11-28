"use client";

import { useState, type FormEvent } from "react";
import { EmailField, PasswordField, ReadOnlyEmail, SubmitButton } from "./controls";
import { Notice } from "./notice";

export function TwoStepSignIn({ action, emailInputType, parseEmail, submitCredentials }: {
  action: string;
  emailInputType?: "email" | "text";
  parseEmail: (value: string) => { email: string } | { error: string };
  submitCredentials: (credentials: { email: string; password: string }) => Promise<string | undefined>;
}) {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordStep, setPasswordStep] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function continueToPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = parseEmail(String(new FormData(form).get("email") ?? ""));
    if ("error" in parsed) {
      setEmailError(parsed.error);
      (form.elements.namedItem("email") as HTMLInputElement).focus();
      return;
    }
    setEmailError("");
    setEmail(parsed.email);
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
      <form key="email" className="gaia-form" method="post" noValidate onSubmit={continueToPassword}>
        <EmailField
          type={emailInputType}
          defaultValue={email}
          autoFocus={Boolean(email)}
          placeholder="nom@entreprise.ch"
          error={emailError}
          onChange={(value) => {
            if (emailError && "email" in parseEmail(value)) setEmailError("");
          }}
        />
        <SubmitButton label="Continuer" />
      </form>
    );
  }

  return (
    <form key="password" className="gaia-form" action={action} method="post" onSubmit={submit}>
      {error && <Notice error>{error}</Notice>}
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
        onChange={() => setError("")}
      />
      <SubmitButton pending={pending} label="Se connecter" pendingLabel="Connexion…" />
    </form>
  );
}
