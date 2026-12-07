import { notFound } from 'next/navigation';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireProviderSession } from '../../../../lib/session';
import { ProviderConsole } from '../../../provider-console';
import { CatalogueEditor } from './catalogue-editor';
import '../branding/branding.css';
import './catalogue.css';

export default async function CataloguePage({ params }: { params: Promise<{ slug: string }> }) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find(entry => entry.slug === slug);
  if (!workspace || !canEditWorkspaceSettings(workspace)) notFound();
  let catalogue;
  try { catalogue = await runtime.workspaces.readCatalogue(slug); } catch { /* A catalogue cannot be approved without a current revision. */ }
  return <ProviderConsole title="Catalogue IA" csrf={auth.session.csrf}>
    <a className="provider-control provider-control-outline branding-back" href={`/#espace-${encodeURIComponent(slug)}`}>Retour aux espaces</a>
    <h2>{workspace.name}</h2>
    <CatalogueEditor catalogue={catalogue} slug={slug} csrf={auth.session.csrf} />
  </ProviderConsole>;
}
