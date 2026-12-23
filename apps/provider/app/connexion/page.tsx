import { gaiaNavy } from '@gaia/provisioning/appearance';
import { GaiaPanel, GaiaScreen, Notice } from '@gaia/ui';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { providerRuntime } from '../../lib/runtime';
import { consoleTabTitle } from '../../src/page-title';
import { saysSessionExpired } from '../../src/sign-in-path';
import { SignInForm } from './sign-in-form';

export const metadata = { title: consoleTabTitle('Connexion') };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ session?: string | string[] }> }) {
  if (providerRuntime().access.sessionFor((await headers()).get('cookie'))) redirect('/');
  const { session } = await searchParams;

  return (
    <GaiaScreen branding={{ kind: 'provider', color: gaiaNavy }}>
      <main>
        <GaiaPanel headingId="sign-in-heading" title="Connexion" description="Console fournisseur" variant="auth">
          {/* Sent here once the session ended: by a page asked, or by an action refused (sessionExpiredPath). The
              encadré stays at both steps, as in the application. */}
          {saysSessionExpired(session) && <Notice info>Votre session a expiré. Reconnectez-vous pour continuer.</Notice>}
          <SignInForm />
        </GaiaPanel>
      </main>
    </GaiaScreen>
  );
}
