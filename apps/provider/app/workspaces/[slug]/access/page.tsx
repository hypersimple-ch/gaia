import { GaiaInfoButton } from '@gaia/ui';
import { canEditWorkspaceSettings, reissueStatuses } from '../../../../src/workspaces';
import { workspaceSheetStatus, workspaceStatuses } from '../../../../src/inventory';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { requireWorkspace, workspaceSheetMetadata } from '../require-workspace';
import { WorkspaceSheet } from '../workspace-sheet';
import { AccessInvitationActions } from './access-invitation-actions';
import { AccessRefreshButton, AccessRefreshProvider } from './access-refresh';
import { GoogleLoginEditor } from './google-login-editor';

export const generateMetadata = workspaceSheetMetadata('access');

export default async function AccessPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  const editable = canEditWorkspaceSettings(workspace);
  const reissuable = reissueStatuses.includes(workspace.status);
  let setting;
  if (editable) {
    try { setting = await runtime.workspaces.readGoogleLoginSetting(slug); } catch { /* The instance may be temporarily unavailable. */ }
  }
  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} email={auth.email} section="access" searchParams={await searchParams}>
      {/* One ⟳ reads the whole tab again (#354), the first invitation and the Google login. */}
      <AccessRefreshProvider>
      <section className="gaia-form" aria-labelledby="invitation-title">
        <div className="provider-section-head">
          <h3 id="invitation-title">Première invitation</h3>
          <AccessRefreshButton />
        </div>
        {/* A status the fiche shows in its banner is not explained twice. */}
        {workspaceSheetStatus(workspace, Date.now()).kind !== 'banner' && <p className="provider-prose">{workspaceStatuses[workspace.status].detail}</p>}
        {(workspace.status === 'ready' || reissuable) && <AccessInvitationActions slug={slug} name={workspace.name} csrf={auth.session.csrf}
          canHandoff={workspace.status === 'ready'} canReissue={reissuable} />}
      </section>
      <section className="gaia-form" aria-labelledby="methods-title">
        <div className="gaia-heading-info">
          <h3 id="methods-title">Méthodes de connexion à Gaia</h3>
          {editable && (
            <GaiaInfoButton label="Informations sur les méthodes de connexion">
              <p>Les membres peuvent se connecter avec leur mot de passe. La connexion Google est indépendante de l’autorisation des outils Google.</p>
            </GaiaInfoButton>
          )}
        </div>
        {editable ? (
          <GoogleLoginEditor key={slug} slug={slug} name={workspace.name} csrf={auth.session.csrf}
            initialSetting={setting} brokerConfigured={!!runtime.googleBroker} />
        ) : <p className="provider-muted provider-prose">Réglages de connexion indisponibles&nbsp;: le provisionnement de l’espace n’est pas confirmé.</p>}
      </section>
      </AccessRefreshProvider>
    </WorkspaceSheet>
  );
}
