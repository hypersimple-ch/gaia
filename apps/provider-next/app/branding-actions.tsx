import { workspaceActionLabel, type WorkspaceAction } from '../../provider/src/inventory';
import type { Workspace } from '../../provider/src/workspaces';

export function BrandingAction({ action, workspace }: { action: WorkspaceAction; workspace: Workspace; csrf: string }) {
  if (action !== 'branding') return null;
  return <a className="provider-control" href={`/workspaces/${encodeURIComponent(workspace.slug)}/branding`}>
    {workspaceActionLabel(action, workspace)}
  </a>;
}
