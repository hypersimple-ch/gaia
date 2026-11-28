"use client";

import { emailInput } from "@gaia/provisioning";
import { EmailField, Notice, PasswordField, ReadOnlyEmail, SubmitButton } from "@gaia/ui";
import { useState, type FormEvent } from "react";
import { postAuth } from "../../../lib/auth";

const signInPath = "/api/auth/sign-in/email";

export function SignInForm() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordStep, setPasswordStep] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function continueToPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const address = String(new FormData(form).get("email") ?? "").trim();
    const parsed = emailInput.safeParse(address);
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0].message);
      (form.elements.namedItem("email") as HTMLInputElement).focus();
      return;
    }
    setEmailError("");
    setEmail(address);
    setPasswordStep(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const response = await postAuth(signInPath, {
        email: email.toLowerCase(),
        password: String(values.get("password")),
      });
      if (response.ok) {
        window.location.replace("/");
        return;
      }
      setError(response.status === 429
        ? "Trop de tentatives. Patientez un instant avant de réessayer."
        : response.status >= 500
          ? "La connexion est momentanément indisponible. Réessayez dans un instant."
          : "Adresse e-mail ou mot de passe incorrect.");
    } catch {
      setError("La connexion est momentanément indisponible. Réessayez dans un instant.");
    }
    setPending(false);
  }
  if (!passwordStep) {
    return (
      <form key="email" className="gaia-form" method="post" noValidate onSubmit={continueToPassword}>
        <EmailField
          defaultValue={email}
          autoFocus={Boolean(email)}
          placeholder="nom@entreprise.ch"
          error={emailError}
          onChange={(value) => {
            if (emailError && emailInput.safeParse(value).success) setEmailError("");
          }}
        />
        <SubmitButton label="Continuer" />
      </form>
    );
  }

  return (
    <form key="password" className="gaia-form" action={signInPath} method="post" onSubmit={submit}>
      {error && <Notice error>{error}</Notice>}
      <ReadOnlyEmail email={email} pending={pending} onModify={() => {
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
