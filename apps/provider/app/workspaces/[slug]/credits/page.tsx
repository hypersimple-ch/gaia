import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireWorkspace, workspaceSheetMetadata } from '../require-workspace';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { WorkspaceSheet } from '../workspace-sheet';
import { CreditEditor } from './credit-editor';
import './credits.css';

export const generateMetadata = workspaceSheetMetadata('credits');

export default async function CreditsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  // The fiche shows this setting once the provisioning of the espace is confirmed: before, nothing is asked of
  // the espace.
  let credits;
  if (canEditWorkspaceSettings(workspace)) {
    try { credits = await runtime.workspaces.readCredits(slug); } catch { /* The tenant may be temporarily unavailable. */ }
  }
  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} email={auth.email} section="credits" searchParams={await searchParams}>
      <CreditEditor slug={slug} csrf={auth.session.csrf} credits={credits} />
    </WorkspaceSheet>
  );
}
