import { workspaceActionLabel, type WorkspaceAction } from '../../provider/src/inventory';
import type { Workspace } from '../../provider/src/workspaces';

export function workspaceBrandingHref(slug: string) {
  return `/workspaces/${encodeURIComponent(slug)}/branding`;
}

export function BrandingAction({ action, workspace }: { action: WorkspaceAction; workspace: Workspace; csrf: string }) {
  if (action !== 'branding') return null;
  return <a className="provider-control" href={workspaceBrandingHref(workspace.slug)}>
    {workspaceActionLabel(action, workspace)}
  </a>;
}
