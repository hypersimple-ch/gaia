"use client";

import { Input, Label, TextField } from "@heroui/react";
import { useState, type FormEvent } from "react";
import { Notice, PasswordField, postAuth, SubmitButton } from "../auth-controls";

const signInPath = "/api/auth/sign-in/email";

export function SignInForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const response = await postAuth(signInPath, {
        email: String(values.get("email")).trim().toLowerCase(),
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

  return (
    <form className="tenant-form" action={signInPath} method="post" onSubmit={submit}>
      {error && <Notice error>{error}</Notice>}
      <TextField name="email" type="email" isRequired isReadOnly={pending} onChange={() => setError("")}>
        <Label>Adresse e-mail</Label>
        <Input id="email" autoComplete="username" spellCheck={false} autoCapitalize="none" enterKeyHint="next" />
      </TextField>
      <PasswordField
        name="password"
        label="Mot de passe"
        autoComplete="current-password"
        pending={pending}
        onChange={() => setError("")}
      />
      <SubmitButton pending={pending} label="Se connecter" pendingLabel="Connexion…" />
    </form>
  );
}
