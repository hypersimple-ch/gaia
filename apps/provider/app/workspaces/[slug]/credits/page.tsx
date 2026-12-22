import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireWorkspace, workspaceSheetMetadata } from '../require-workspace';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { WorkspaceSheet } from '../workspace-sheet';
import { CreditEditor } from './credit-editor';
import './credits.css';

export const generateMetadata = workspaceSheetMetadata('credits');

export default async function CreditsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  const editable = canEditWorkspaceSettings(workspace);
  let credits;
  if (editable) {
    try { credits = await runtime.workspaces.readCredits(slug); } catch { /* The tenant may be temporarily unavailable. */ }
  }
  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} email={auth.email} section="credits" searchParams={await searchParams}>
      {editable ? <CreditEditor slug={slug} csrf={auth.session.csrf} credits={credits} />
        : <p>Réglage de l’enveloppe indisponible&nbsp;: le provisionnement de l’espace n’est pas confirmé.</p>}
    </WorkspaceSheet>
  );
}
