import { redirect } from 'next/navigation';
import { workspaceSheetHref, type WorkspaceSearchParams } from '../../../../src/workspace-sheet';

export default async function AssignmentsRedirectPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<WorkspaceSearchParams>;
}) {
  const { slug } = await params;
  redirect(workspaceSheetHref(slug, 'catalogue', await searchParams));
}
