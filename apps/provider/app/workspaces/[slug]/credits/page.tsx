import { notFound } from 'next/navigation';
import { canEditBranding } from '../../../../src/workspaces';
import { requireProviderSession } from '../../../../lib/session';
import { ProviderConsole } from '../../../provider-console';
import { CreditEditor } from './credit-editor';
import '../branding/branding.css';
import './credits.css';

export default async function CreditsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find((entry) => entry.slug === slug);
  if (!workspace || !canEditBranding(workspace)) notFound();
  const back = `/#espace-${encodeURIComponent(slug)}`;
  let credits;
  try { credits = await runtime.workspaces.readCredits(slug); } catch { /* The tenant may be temporarily unavailable. */ }
  return (
    <ProviderConsole title="Enveloppe de crédits IA" csrf={auth.session.csrf}>
      <a className="provider-control provider-control-outline branding-back" href={back}>Retour aux espaces</a>
      <h2>{workspace.name}</h2>
      {credits ? <CreditEditor key={JSON.stringify(credits)} slug={slug} csrf={auth.session.csrf} credits={credits} /> :
        <p role="alert">Impossible de charger les crédits de cet espace. Actualisez la page avant de réessayer.</p>}
    </ProviderConsole>
  );
}
