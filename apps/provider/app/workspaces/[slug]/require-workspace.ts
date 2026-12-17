import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireProviderSession } from '../../../lib/session';
import { workspaceSheetTabTitle } from '../../../src/page-title';
import type { WorkspaceSection } from '../../../src/workspace-sheet';

export async function requireWorkspace(params: Promise<{ slug: string }>) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find(entry => entry.slug === slug);
  if (!workspace) notFound();
  return { auth, runtime, workspace, slug };
}

// The tab of the browser names the espace, then the tab of its fiche: « Cabinet des Alpes · Accès · Console Gaia ».
export function workspaceSheetMetadata(section: WorkspaceSection) {
  return async ({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> => {
    const { workspace } = await requireWorkspace(params);
    return { title: workspaceSheetTabTitle(workspace.name, section) };
  };
}
