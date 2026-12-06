import { notFound } from 'next/navigation';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireProviderSession } from '../../../../lib/session';
import { workspaceSheetBack, type WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { WorkspaceSheet } from '../workspace-sheet';
import { BrandingEditor } from './branding-editor';
import './branding.css';

export default async function BrandingPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find((workspace) => workspace.slug === slug);
  if (!workspace) notFound();
  const criteria = await searchParams;
  const back = workspaceSheetBack(criteria, slug);
  const verifying = Boolean(workspace.brandingUnconfirmed);
  const editable = canEditWorkspaceSettings(workspace);
  const initial = editable ? undefined : runtime.workspaces.initialBranding(slug);

  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} section="branding" searchParams={criteria}>
      {editable ? <BrandingEditor key={slug} slug={slug} csrf={auth.session.csrf} back={back} verifying={verifying} /> : (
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
