import { GaiaInfoButton } from '@gaia/ui';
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
  const initial = canEditWorkspaceSettings(workspace) ? undefined : runtime.workspaces.initialBranding(slug);

  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} email={auth.email} section="branding" searchParams={criteria}
      // What was asked at the creation is known without the espace: it stays, what it is behind ⓘ (#365).
      unconfirmed={(
        <div className="sheet-initial">
          <div className="gaia-heading-info">
            <strong>Apparence initiale non confirmée par l’instance</strong>
            <GaiaInfoButton label="Informations sur l’apparence initiale">
              <p>Ces valeurs sont celles demandées lors de la création, pas les réglages effectifs de l’espace.</p>
            </GaiaInfoButton>
          </div>
          {initial && <dl>
            <dt>Nom affiché</dt><dd>{initial.name}</dd>
            <dt>Couleur des actions</dt><dd>{initial.color}</dd>
          </dl>}
        </div>
      )}>
      <BrandingEditor key={slug} slug={slug} csrf={auth.session.csrf} verifying={verifying} />
    </WorkspaceSheet>
  );
}
