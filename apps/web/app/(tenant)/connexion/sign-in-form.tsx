"use client";

import { emailInput } from "@gaia/provisioning";
import { TwoStepSignIn } from "@gaia/ui";
import { postAuth } from "../../../lib/auth";

const signInPath = "/api/auth/sign-in/email";

const unavailable = "La connexion est momentanément indisponible. Réessayez dans un instant.";

function parseEmail(value: string) {
  const parsed = emailInput.safeParse(value);
  return parsed.success
    ? { email: value.trim() }
    : { error: parsed.error.issues[0].message };
}

async function submitCredentials({ email, password }: { email: string; password: string }) {
  try {
    const response = await postAuth(signInPath, { email: email.toLowerCase(), password });
    if (response.ok) {
      window.location.replace("/");
      return;
    }
    if (response.status === 429) return "Trop de tentatives. Patientez un instant avant de réessayer.";
    return response.status >= 500 ? unavailable : "Adresse e-mail ou mot de passe incorrect.";
  } catch {
    return unavailable;
  }
}

export function SignInForm() {
  return <TwoStepSignIn action={signInPath} parseEmail={parseEmail} submitCredentials={submitCredentials} />;
}
