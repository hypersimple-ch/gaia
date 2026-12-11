import { GaiaEmptyState, Notice } from '@gaia/ui';
import { requireWorkspace } from '../require-workspace';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { WorkspaceSheet } from '../workspace-sheet';

export default async function AssistancePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, workspace } = await requireWorkspace(params);
  const editable = canEditWorkspaceSettings(workspace);
  return (
    <WorkspaceSheet workspace={workspace} section="assistance" csrf={auth.session.csrf} email={auth.email} searchParams={await searchParams}>
      <section className="gaia-form provider-prose" aria-labelledby="assistance-title">
        <h3 id="assistance-title">Session représentée</h3>
        <Notice note>Vous restez sous l’identité fournisseur. Aucune session cliente n’a été ouverte.</Notice>
        <GaiaEmptyState
          title={editable ? 'Assistance indisponible.' : 'Provisionnement requis.'}
          description={editable
            ? 'Le démarrage d’une session représentée n’est pas disponible.'
            : 'Assistance indisponible : le provisionnement de cet espace n’est pas confirmé.'}
        />
      </section>
    </WorkspaceSheet>
  );
}
