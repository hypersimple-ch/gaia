import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireWorkspace } from '../require-workspace';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { WorkspaceSheet } from '../workspace-sheet';
import { CatalogueEditor } from './catalogue-editor';
import '../branding/branding.css';
import './catalogue.css';

export default async function CataloguePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  const editable = canEditWorkspaceSettings(workspace);
  let catalogue;
  if (editable) {
    try { catalogue = await runtime.workspaces.readCatalogue(slug); } catch { /* An unreadable catalogue cannot be approved. */ }
  }
  return <WorkspaceSheet workspace={workspace} section="catalogue" csrf={auth.session.csrf} searchParams={await searchParams}>
    {editable ? <>
      <p>Ces réglages concernent {workspace.name} uniquement. <a href={`/workspaces/${encodeURIComponent(slug)}/assignments`}>Gérer les affectations IA par connexion</a>.</p>
      <CatalogueEditor catalogue={catalogue} slug={slug} csrf={auth.session.csrf} />
    </> : <p>Confirmez le provisionnement de l’espace avant de configurer ses routes IA.</p>}
  </WorkspaceSheet>;
}
