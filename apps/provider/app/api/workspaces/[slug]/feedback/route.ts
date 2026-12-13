import { protectedForm } from '../../../../../lib/forms.ts';

// « Recueillir les avis » of an espace (ticket #238): the requested state is pushed over the administration
// channel, and only the state the espace applied is answered.
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime } = result;
  const enabled = form.get('enabled');
  if (enabled !== 'true' && enabled !== 'false') return new Response('Réglage du recueil des avis invalide.', { status: 400 });
  try {
    const setting = await runtime.workspaces.updateFeedbackSetting(slug, { enabled: enabled === 'true' });
    return Response.json(setting, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return new Response(error.message, { status: 400 });
  }
}
