import { ActionLink } from '@gaia/ui';
import type { Metadata } from 'next';
import { requireProviderSession } from '../lib/session';
import { consoleTabTitle } from '../src/page-title';
import { ProviderConsole } from './provider-console';

export const metadata: Metadata = { title: consoleTabTitle('Page introuvable') };

// An unknown address, or an espace that does not exist (requireWorkspace), in the frame of the console. Without
// a session, the connexion comes first: nothing tells there which addresses exist.
export default async function NotFound() {
  const { auth } = await requireProviderSession();
  return (
    <ProviderConsole title="Page introuvable" csrf={auth.session.csrf} email={auth.email} section="introuvable">
      <p className="provider-prose">Aucun espace ni aucune page ne correspond à cette adresse.</p>
      <div><ActionLink href="/" variant="secondary">Retour aux espaces</ActionLink></div>
    </ProviderConsole>
  );
}
