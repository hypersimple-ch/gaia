import { googleToolsCapabilityUpdateInput } from '@gaia/provisioning/google-tools';
import { protectedForm } from '../../../../../lib/forms.ts';

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime } = result;
  const rawCapability = form.get('capability');
  const rawEnabled = form.get('enabled');
  const rawRevision = form.get('revision');
  if ((rawEnabled !== 'true' && rawEnabled !== 'false') || !rawRevision || !/^\d+$/.test(rawRevision)) {
    return new Response('Réglage des outils métier Google invalide.', { status: 400 });
  }
  const parsed = googleToolsCapabilityUpdateInput.safeParse({
    capability: rawCapability,
    enabled: rawEnabled === 'true',
    revision: Number(rawRevision),
  });
  if (!parsed.success) {
    return new Response('Réglage des outils métier Google invalide.', { status: 400 });
  }
  if (parsed.data.enabled && !runtime.googleToolsBroker) {
    return new Response('Les outils Google ne sont pas configurés chez le fournisseur.', { status: 503 });
  }
  try {
    const setting = await runtime.workspaces.updateGoogleToolsCapabilities(slug, parsed.data);
    return Response.json(setting, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return new Response(error.message, { status: 400 });
  }
}
