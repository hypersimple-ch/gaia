import { gaiaNavy } from '@gaia/provisioning/appearance';
import { GaiaPanel, GaiaScreen } from '@gaia/ui';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { providerRuntime } from '../../lib/runtime';
import { SignInForm } from './sign-in-form';

export default async function SignInPage() {
  if (providerRuntime().access.sessionFor((await headers()).get('cookie'))) redirect('/');

  return (
    <GaiaScreen branding={{ name: 'Gaia', logoUrl: '/gaia.svg', color: gaiaNavy }}>
      <GaiaPanel headingId="sign-in-heading" title="Connexion" description="Console fournisseur" variant="auth">
        <SignInForm />
      </GaiaPanel>
    </GaiaScreen>
  );
}
