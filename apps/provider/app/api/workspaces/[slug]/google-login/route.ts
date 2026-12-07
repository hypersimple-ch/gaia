import { protectedForm } from '../../../../../lib/forms';

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime } = result;
  const google = form.get('google');
  const rawRevision = form.get('revision');
  const revision = Number(rawRevision);
  if ((google !== 'true' && google !== 'false') || !rawRevision || !/^\d+$/.test(rawRevision) ||
      !Number.isSafeInteger(revision) || revision > 2_147_483_647) {
    return new Response('Réglage de connexion Google invalide.', { status: 400 });
  }
  if (google === 'true' && !runtime.googleBroker) {
    return new Response('La connexion Google n’est pas configurée chez le fournisseur.', { status: 503 });
  }
  try {
    const setting = await runtime.workspaces.updateGoogleLoginSetting(slug, { google: google === 'true', revision });
    return Response.json(setting, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return new Response(error.message, { status: 400 });
  }
}
