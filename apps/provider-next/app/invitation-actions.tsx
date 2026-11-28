import { workspaceActionLabel, type WorkspaceAction } from '../../provider/src/inventory';
import type { Workspace } from '../../provider/src/workspaces';
import { InvitationDialog } from './invitation-dialog';

export function InvitationAction({ action, workspace, csrf }: { action: WorkspaceAction; workspace: Workspace; csrf: string }) {
  if (action !== 'handoff' && action !== 'reissue' && action !== 'email') return null;
  return <InvitationDialog action={action} slug={workspace.slug} name={workspace.name}
    label={workspaceActionLabel(action, workspace)} csrf={csrf} />;
}
