import { protectedForm } from '../../../../../../lib/forms.ts';

// Updating the conversational settings of the chat assignments of an espace (ticket #213).
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime } = result;
  const outcome = await runtime.inference.updateChatSettings(slug, form);
  if (outcome.status === 'invalid') return Response.json({ error: outcome.error, field: outcome.field }, { status: 400 });
  return Response.json(outcome.settings);
}
