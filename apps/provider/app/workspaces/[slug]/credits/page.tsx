import { notFound } from 'next/navigation';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireProviderSession } from '../../../../lib/session';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { WorkspaceSheet } from '../workspace-sheet';
import { CreditEditor } from './credit-editor';
import '../branding/branding.css';
import './credits.css';

export default async function CreditsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find((entry) => entry.slug === slug);
  if (!workspace) notFound();
  const editable = canEditWorkspaceSettings(workspace);
  let credits;
  if (editable) {
    try { credits = await runtime.workspaces.readCredits(slug); } catch { /* The tenant may be temporarily unavailable. */ }
  }
  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} section="credits" searchParams={await searchParams}>
      {editable ? <CreditEditor slug={slug} csrf={auth.session.csrf} credits={credits} />
        : <p>Réglage de l’enveloppe indisponible : le provisionnement de l’espace n’est pas confirmé.</p>}
    </WorkspaceSheet>
  );
}
