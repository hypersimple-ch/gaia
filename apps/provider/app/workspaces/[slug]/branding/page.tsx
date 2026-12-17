import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireWorkspace, workspaceSheetMetadata } from '../require-workspace';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { WorkspaceSheet } from '../workspace-sheet';
import { BrandingEditor } from './branding-editor';
import './branding.css';

export const generateMetadata = workspaceSheetMetadata('branding');

export default async function BrandingPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  const criteria = await searchParams;
  const verifying = Boolean(workspace.brandingUnconfirmed);
  const editable = canEditWorkspaceSettings(workspace);
  const initial = editable ? undefined : runtime.workspaces.initialBranding(slug);

  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} email={auth.email} section="branding" searchParams={criteria}>
      {editable ? <BrandingEditor key={slug} slug={slug} csrf={auth.session.csrf} verifying={verifying} /> : (
        <div className="sheet-initial">
          <strong>Apparence initiale non confirmée par l’instance</strong>
          <p>Ces valeurs sont celles demandées lors de la création, pas les réglages effectifs de l’espace.</p>
          {initial && <dl>
            <dt>Nom affiché</dt><dd>{initial.name}</dd>
            <dt>Adresse du logo</dt><dd>{initial.logoUrl || 'Aucun logo demandé'}</dd>
            <dt>Couleur des actions</dt><dd>{initial.color}</dd>
          </dl>}
        </div>
      )}
    </WorkspaceSheet>
  );
}
