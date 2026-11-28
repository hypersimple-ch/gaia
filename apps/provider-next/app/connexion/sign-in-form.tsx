'use client';

import { TwoStepSignIn } from '@gaia/ui';

const action = '/api/login';

export function SignInForm() {
  return (
    <TwoStepSignIn
      action={action}
      authenticate={(credentials) => fetch(action, { method: 'POST', body: new URLSearchParams(credentials) })}
    />
  );
}
