"use client";

import { useState, type FormEvent } from "react";
import { EmailField, PasswordField, ReadOnlyEmail, SubmitButton } from "./controls";
import { ActionToast } from "./action-toast";

const passwordMessages = ["Saisissez votre mot de passe."] as const;

export function TwoStepSignIn({ action, emailInputType, isEmailValid, submitCredentials }: {
  action: string;
  emailInputType?: "email" | "text";
  isEmailValid: (value: string) => boolean;
  submitCredentials: (credentials: { email: string; password: string }) => Promise<{ title: string; description?: string } | undefined>;
}) {
  const [email, setEmail] = useState("");
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [passwordInvalid, setPasswordInvalid] = useState(false);
  const [passwordStep, setPasswordStep] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ title: string; description?: string }>();

  function continueToPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = String(new FormData(form).get("email") ?? "");
    if (!isEmailValid(value)) {
      setEmailInvalid(true);
      (form.elements.namedItem("email") as HTMLInputElement).focus();
      return;
    }
    setEmailInvalid(false);
    setEmail(value.trim());
    setPasswordStep(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password") ?? "");
    setError(undefined);
    if (!password) {
      setPasswordInvalid(true);
      (form.elements.namedItem("password") as HTMLInputElement).focus();
      return;
    }
    setPasswordInvalid(false);
    setPending(true);
    const feedback = await submitCredentials({ email, password });
    if (feedback !== undefined) {
      setError(feedback);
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
            if (emailInvalid && isEmailValid(value)) setEmailInvalid(false);
          }}
        />
        <SubmitButton size="lg" fullWidth label="Continuer" />
      </form>
    );
  }

  return (
    <form key="password" className="gaia-form" action={action} method="post" noValidate onSubmit={submit}>
      <ActionToast {...error} error />
      <ReadOnlyEmail type={emailInputType} email={email} pending={pending} onModify={() => {
        setError(undefined);
        setPasswordInvalid(false);
        setPasswordStep(false);
      }} />
      <PasswordField
        name="password"
        label="Mot de passe"
        autoComplete="current-password"
        autoFocus
        pending={pending}
        messages={passwordMessages}
        error={passwordInvalid ? passwordMessages[0] : undefined}
        onChange={(value) => {
          if (passwordInvalid && value) setPasswordInvalid(false);
        }}
      />
      <SubmitButton size="lg" fullWidth pending={pending} label="Se connecter" pendingLabel="Connexion…" />
    </form>
  );
}
