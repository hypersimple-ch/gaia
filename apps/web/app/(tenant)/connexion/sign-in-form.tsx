"use client";

import { emailInput } from "@gaia/provisioning";
import { TwoStepSignIn } from "@gaia/ui";
import type { ReactNode } from "react";
import { postAuth } from "../../../lib/auth";
import { clearGoogleRefusal } from "../google-refusal";

const signInPath = "/api/auth/sign-in/email";

const unavailable = { title: "Connexion momentanément indisponible", description: "Réessayez dans un instant." };

function isEmailValid(value: string) {
  return emailInput.safeParse(value).success;
}

async function submitCredentials({ email, password }: { email: string; password: string }) {
  clearGoogleRefusal();
  try {
    const response = await postAuth(signInPath, { email: email.toLowerCase(), password });
    if (response.ok) {
      window.location.replace("/");
      return;
    }
    if (response.status === 429) return { title: "Trop de tentatives", description: "Patientez un instant avant de réessayer." };
    return response.status >= 500 ? unavailable : { title: "Adresse e-mail ou mot de passe incorrect" };
  } catch {
    return unavailable;
  }
}

export function SignInForm({ addressStepContent }: { addressStepContent: ReactNode }) {
  return <TwoStepSignIn action={signInPath} isEmailValid={isEmailValid} submitCredentials={submitCredentials} addressStepContent={addressStepContent} />;
}
