import { notFound } from 'next/navigation';
import { requireProviderSession } from '../../../lib/session';

export async function requireWorkspace(params: Promise<{ slug: string }>) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find(entry => entry.slug === slug);
  if (!workspace) notFound();
  return { auth, runtime, workspace, slug };
}
