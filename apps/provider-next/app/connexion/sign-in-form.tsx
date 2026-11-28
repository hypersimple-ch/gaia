'use client';

import { TwoStepSignIn } from '@gaia/ui';
import { isProviderEmail, normalizeProviderEmail } from '../../../provider/src/login-email';

const action = '/api/login';
const unavailable = 'La connexion est momentanément indisponible. Réessayez dans un instant.';

function parseEmail(value: string) {
  return isProviderEmail(normalizeProviderEmail(value))
    ? { email: value.trim() }
    : { error: 'Saisissez une adresse e-mail valide.' };
}

async function submitCredentials(credentials: { email: string; password: string }) {
  try {
    const response = await fetch(action, { method: 'POST', body: new URLSearchParams(credentials) });
    if (response.ok) {
      window.location.replace('/');
      return;
    }
    if (response.status === 429) return 'Trop de tentatives. Patientez un instant avant de réessayer.';
    return response.status >= 500 ? unavailable : 'Adresse e-mail ou mot de passe incorrect.';
  } catch {
    return unavailable;
  }
}

export function SignInForm() {
  // Native email fields can reject or rewrite addresses allowed by the provider.
  return (
    <TwoStepSignIn
      action={action}
      emailInputType="text"
      parseEmail={parseEmail}
      submitCredentials={submitCredentials}
    />
  );
}
