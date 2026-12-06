import { requireWorkspace } from '../require-workspace';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { WorkspaceSheet } from '../workspace-sheet';

export default async function AssistancePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, workspace } = await requireWorkspace(params);
  return <WorkspaceSheet workspace={workspace} section="assistance" csrf={auth.session.csrf} searchParams={await searchParams}>
    <p>{canEditWorkspaceSettings(workspace)
      ? 'Le démarrage d’une session représentée n’est pas disponible.'
      : 'Assistance indisponible : le provisionnement de cet espace n’est pas confirmé.'}</p>
    <p>Vous restez sous l’identité fournisseur. Aucune session cliente n’a été ouverte.</p>
  </WorkspaceSheet>;
}
