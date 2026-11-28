import { GaiaPanel, SubmitButton } from '@gaia/ui';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { providerRuntime } from '../lib/runtime';

export default async function ConsolePage() {
  const auth = providerRuntime().access.sessionFor((await headers()).get('cookie'));
  if (!auth) redirect('/connexion');

  return (
    <GaiaPanel headingId="console-heading" title="Console fournisseur" description="Session fournisseur ouverte.">
      <form className="gaia-form" action="/api/logout" method="post">
        <input type="hidden" name="csrf" value={auth.session.csrf} />
        <SubmitButton label="Se déconnecter" />
      </form>
    </GaiaPanel>
  );
}
