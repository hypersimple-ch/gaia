import { notFound } from 'next/navigation';
import { canEditBranding } from '../../../../src/workspaces';
import { requireProviderSession } from '../../../../lib/session';
import { ProviderConsole } from '../../../provider-console';
import '../branding/branding.css';

export default async function GoogleLoginPage({ params }: { params: Promise<{ slug: string }> }) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find(entry => entry.slug === slug);
  if (!workspace || !canEditBranding(workspace)) notFound();
  const back = `/#espace-${encodeURIComponent(slug)}`;
  let setting;
  try { setting = await runtime.workspaces.readGoogleLoginSetting(slug); } catch { /* The instance may be temporarily unavailable. */ }
  return (
    <ProviderConsole title="Connexion Google" csrf={auth.session.csrf}>
      <a className="provider-control provider-control-outline branding-back" href={back}>Retour aux espaces</a>
      <h2>{workspace.name}</h2>
      {setting
        ? <p>Connexion Google : <strong>{setting.google ? 'Activée' : 'Désactivée'}</strong></p>
        : <p>Connexion Google : <strong>État indisponible</strong>. Actualisez la page pour réessayer.</p>}
    </ProviderConsole>
  );
}
