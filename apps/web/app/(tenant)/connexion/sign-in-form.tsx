"use client";

import { emailInput } from "@gaia/provisioning";
import { Button, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState, type FormEvent } from "react";
import { LockedEmail, Notice, PasswordField, postAuth, SubmitButton } from "../auth-controls";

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
      <form key="email" className="tenant-form" method="post" noValidate onSubmit={continueToPassword}>
        <TextField
          name="email"
          type="email"
          isRequired
          defaultValue={email}
          autoFocus={Boolean(email)}
          validationBehavior="aria"
          isInvalid={Boolean(emailError)}
          onChange={(value) => {
            if (emailError && emailInput.safeParse(value).success) setEmailError("");
          }}
        >
          <Label>Adresse e-mail</Label>
          <Input id="email" autoComplete="username" spellCheck={false} enterKeyHint="next" placeholder="nom@entreprise.ch" />
          {emailError && <FieldError><span role="alert">{emailError}</span></FieldError>}
        </TextField>
        <Button type="submit" className="primary-action">Continuer</Button>
      </form>
    );
  }

  return (
    <form key="password" className="tenant-form" action={signInPath} method="post" onSubmit={submit}>
      {error && <Notice error>{error}</Notice>}
      <div className="sign-in-email">
        <LockedEmail email={email} />
        <Button type="button" variant="ghost" className="modify-email" isDisabled={pending} onPress={() => {
          setError("");
          setPasswordStep(false);
        }}>Modifier</Button>
      </div>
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
