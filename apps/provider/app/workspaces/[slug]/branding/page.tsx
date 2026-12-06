import { notFound } from 'next/navigation';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireProviderSession } from '../../../../lib/session';
import { ProviderConsole } from '../../../provider-console';
import { BrandingEditor } from './branding-editor';
import './branding.css';

export default async function BrandingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find((workspace) => workspace.slug === slug);
  if (!workspace || !canEditWorkspaceSettings(workspace)) notFound();
  const back = `/#espace-${encodeURIComponent(slug)}`;
  const verifying = Boolean(workspace.brandingUnconfirmed);
  const title = verifying ? 'Vérifier l’apparence' : 'Modifier l’apparence';

  return (
    <ProviderConsole title={title} csrf={auth.session.csrf}>
      <a className="provider-control provider-control-outline branding-back" href={back}>Retour aux espaces</a>
      <BrandingEditor key={slug} slug={slug} csrf={auth.session.csrf} back={back} verifying={verifying} />
    </ProviderConsole>
  );
}
