'use client';

import { TwoStepSignIn } from '@gaia/ui';
import { isProviderEmail, normalizeProviderEmail } from '../../src/login-email';

const action = '/api/login';
const unavailable = { title: 'Connexion momentanément indisponible', description: 'Réessayez dans un instant.' };

function isEmailValid(value: string) {
  return isProviderEmail(normalizeProviderEmail(value));
}

async function submitCredentials(credentials: { email: string; password: string }) {
  try {
    const response = await fetch(action, { method: 'POST', body: new URLSearchParams(credentials) });
    if (response.ok) {
      window.location.replace('/');
      return;
    }
    if (response.status === 429) return { title: 'Trop de tentatives', description: 'Patientez un instant avant de réessayer.' };
    return response.status >= 500 ? unavailable : { title: 'Adresse e-mail ou mot de passe incorrect' };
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
      isEmailValid={isEmailValid}
      submitCredentials={submitCredentials}
    />
  );
}
