import { GaiaPanel } from '@gaia/ui';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { providerRuntime } from '../../lib/runtime';
import { SignInForm } from './sign-in-form';

export default async function SignInPage() {
  if (providerRuntime().access.sessionFor((await headers()).get('cookie'))) redirect('/');

  return (
    <GaiaPanel headingId="sign-in-heading" title="Connexion" description="Console fournisseur" variant="auth">
      <SignInForm />
    </GaiaPanel>
  );
}
