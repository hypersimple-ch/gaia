import { notFound } from 'next/navigation';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireProviderSession } from '../../../../lib/session';
import { ProviderConsole } from '../../../provider-console';
import { GoogleLoginEditor } from './google-login-editor';
import '../branding/branding.css';

export default async function GoogleLoginPage({ params }: { params: Promise<{ slug: string }> }) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find(entry => entry.slug === slug);
  if (!workspace || !canEditWorkspaceSettings(workspace)) notFound();
  const back = `/#espace-${encodeURIComponent(slug)}`;
  let setting;
  try { setting = await runtime.workspaces.readGoogleLoginSetting(slug); } catch { /* The instance may be temporarily unavailable. */ }
  return (
    <ProviderConsole title="Connexion Google" csrf={auth.session.csrf}>
      <a className="provider-control provider-control-outline branding-back" href={back}>Retour aux espaces</a>
      <h2>{workspace.name}</h2>
      <GoogleLoginEditor key={slug} slug={slug} name={workspace.name} csrf={auth.session.csrf}
        initialSetting={setting} brokerConfigured={!!runtime.googleBroker} />
    </ProviderConsole>
  );
}
