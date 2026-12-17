import { gaiaNavy } from '@gaia/provisioning/appearance';
import { GaiaPanel, GaiaScreen } from '@gaia/ui';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { providerRuntime } from '../../lib/runtime';
import { consoleTabTitle } from '../../src/page-title';
import { SignInForm } from './sign-in-form';

export const metadata = { title: consoleTabTitle('Connexion') };

export default async function SignInPage() {
  if (providerRuntime().access.sessionFor((await headers()).get('cookie'))) redirect('/');

  return (
    <GaiaScreen branding={{ kind: 'provider', color: gaiaNavy }}>
      <main>
        <GaiaPanel headingId="sign-in-heading" title="Connexion" description="Console fournisseur" variant="auth">
          <SignInForm />
        </GaiaPanel>
      </main>
    </GaiaScreen>
  );
}
